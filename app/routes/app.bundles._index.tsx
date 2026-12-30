import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Link as RouterLink,
  useLoaderData,
  useNavigate,
  useSubmit,
  useSearchParams,
  useActionData,
} from "@remix-run/react";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Page,
  Text,
  BlockStack,
  Badge,
  Button,
  TextField,
  Pagination,
  Checkbox,
  Banner,
  Icon,
  Link,
  Modal,
  Popover,
  ActionList,
} from "@shopify/polaris";
import { PlusIcon, SearchIcon, MenuHorizontalIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { BundlePlanBadge } from "../components/BundlePlanBadge";
import { BUNDLE_TYPES, EditorIcon, EDITOR_ICONS, editorCss } from "../components/BundleEditorUI";
import { getBundlePlans } from "../utils/bundlePlan.server";
import db from "../db.server";
import { planIncludes } from "../utils/planFeatures";
import { getShopPlanFromDB } from "../utils/planUtils";
import { activationLimitError } from "../utils/planLimit.server";
import { bundleSummary, bundleSummaryCount } from "../utils/bundleSummary";
import { getBundleEditPath, getNewBundlePath } from "../utils/bundleRoutes";
import { deleteMixMatchParentProduct } from "../utils/mixMatchParentProduct.server";
import {
  syncBundleConfigToDiscount,
  deleteShopifyDiscount,
} from "../utils/syncDiscount.server";
import {
  syncStandaloneBundleStatus,
  deleteStandaloneBundleProduct,
} from "../utils/syncStandaloneBundleProduct.server";

async function syncDiscountAfterChange(admin: any, shop: string) {
  const remainingCount = await db.bundle.count({
    where: { shop, status: "ACTIVE" },
  });
  try {
    if (remainingCount === 0) {
      await deleteShopifyDiscount(admin, shop);
    } else {
      await syncBundleConfigToDiscount(admin, shop);
    }
  } catch (err) {
    console.error("[Bundler] Post-change discount sync failed:", err);
  }
}

const PAGE_SIZE = 10;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const search = url.searchParams.get("search") || "";
  const statusParam = url.searchParams.get("status");
  const status =
    statusParam === "ACTIVE" || statusParam === "PAUSED" ? statusParam : "ALL";

  const matching = {
    shop,
    ...(search.trim() ? { name: { contains: search.trim() } } : {}),
  };
  const [all, active] = await Promise.all([
    db.bundle.count({ where: matching }),
    db.bundle.count({ where: { ...matching, status: "ACTIVE" } }),
  ]);
  const counts = { ALL: all, ACTIVE: active, PAUSED: all - active };
  const hasBundles = all > 0 || (await db.bundle.count({ where: { shop } })) > 0;

  // Stay on a page that exists, e.g. after deleting the last bundle of a page.
  const total = counts[status];
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(
    lastPage,
    Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1),
  );

  const bundles = await db.bundle.findMany({
    where: {
      ...matching,
      // Everything that isn't active is shown as paused.
      ...(status === "ACTIVE" ? { status: "ACTIVE" } : {}),
      ...(status === "PAUSED" ? { status: { not: "ACTIVE" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    include: {
      quantityBreaks: true,
      _count: bundleSummaryCount,
    },
  });

  const bundlePlans = await getBundlePlans(admin, shop, bundles);

  const canBulk = planIncludes((await getShopPlanFromDB(shop)).key, "pro");

  return json({ bundles, total, page, search, status, counts, hasBundles, bundlePlans, canBulk });
};

const STANDALONE_STATUS_WARNING =
  "Status saved, but some standalone bundle products couldn't be updated in Shopify. Please try again.";

type BundleActionData = {
  success: boolean;
  deletedCount: number;
  warning?: string;
  blockedBundles: {
    id: string;
    name: string;
    orders: {
      orderId: string;
      orderNumber: string | null;
      shopifyOrderId: string;
    }[];
  }[];
};

const limitReached = (warning: string) =>
  json<BundleActionData>({ success: false, deletedCount: 0, blockedBundles: [], warning });

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  // Changing several bundles at once is a Pro feature; one at a time always works.
  if (intent === "delete" || intent === "bulkStatus") {
    const count = (JSON.parse(formData.get("ids") as string) as string[]).length;
    if (count > 1 && !planIncludes((await getShopPlanFromDB(session.shop)).key, "pro")) {
      return limitReached("Changing several bundles at once is available on the Pro plan. Select one bundle, or upgrade your plan.");
    }
  }

  if (intent === "delete") {
    const ids = JSON.parse(formData.get("ids") as string) as string[];

    const [linkedBundleOrders, linkedLineItems] = await Promise.all([
      db.bundleOrder.findMany({
        where: { bundleId: { in: ids } },
        select: { bundleId: true },
        distinct: ["bundleId"],
      }),
      db.shopifyOrderLineItem.findMany({
        where: { bundleId: { in: ids } },
        select: { bundleId: true },
        distinct: ["bundleId"],
      }),
    ]);

    const linkedIds = Array.from(
      new Set([
        ...linkedBundleOrders.map((b) => b.bundleId),
        ...linkedLineItems
          .map((l) => l.bundleId)
          .filter((id): id is string => id !== null),
      ]),
    );

    const deletableIds = ids.filter((id) => !linkedIds.includes(id));

    // ✅ Har blocked bundle ke liye uske linked order IDs bhi nikalo
    let blockedBundles: {
      id: string;
      name: string;
      orders: {
        orderId: string;
        orderNumber: string | null;
        shopifyOrderId: string;
      }[];
    }[] = [];

    if (linkedIds.length > 0) {
      const bundles = await db.bundle.findMany({
        where: { id: { in: linkedIds } },
        select: { id: true, name: true },
      });

      blockedBundles = await Promise.all(
        bundles.map(async (b) => {
          const [fromBundleOrder, fromLineItem] = await Promise.all([
            db.bundleOrder.findMany({
              where: { bundleId: b.id },
              select: { orderId: true },
              distinct: ["orderId"],
            }),
            db.shopifyOrderLineItem.findMany({
              where: { bundleId: b.id },
              select: { orderId: true },
              distinct: ["orderId"],
            }),
          ]);

          const orderInternalIds = Array.from(
            new Set([
              ...fromBundleOrder.map((o) => o.orderId),
              ...fromLineItem.map((o) => o.orderId),
            ]),
          );

          const orders = await db.shopifyOrder.findMany({
            where: { id: { in: orderInternalIds } },
            select: { id: true, orderNumber: true, shopifyOrderId: true },
          });

          return {
            id: b.id,
            name: b.name,
            orders: orders.map((o) => ({
              orderId: o.id,
              orderNumber: o.orderNumber,
              shopifyOrderId: o.shopifyOrderId,
            })),
          };
        }),
      );
    }

    if (deletableIds.length > 0) {
      // Read the standalone bundles' Shopify products before the rows are gone.
      const standaloneProducts = await db.standaloneBundleProduct.findMany({
        where: {
          bundleId: { in: deletableIds },
          bundle: { shop: session.shop },
        },
        select: { shopifyProductId: true },
      });
      // Same for mix & match bundles' cart bundle-line parent products.
      const mixMatchParents = await db.mixMatchSettings.findMany({
        where: {
          bundleId: { in: deletableIds },
          shop: session.shop,
          parentProductId: { not: null },
        },
        select: { parentProductId: true },
      });

      await db.bundle.deleteMany({
        where: { id: { in: deletableIds }, shop: session.shop },
      });
      await db.bundleSubscriptionSettings.deleteMany({
        where: { bundle_id: { in: deletableIds } },
      });
      await syncDiscountAfterChange(admin, session.shop);

      for (const p of standaloneProducts) {
        await deleteStandaloneBundleProduct(admin, p.shopifyProductId);
      }
      for (const p of mixMatchParents) {
        await deleteMixMatchParentProduct(admin, p.parentProductId);
      }
    }

    return json<BundleActionData>({
      success: true,
      deletedCount: deletableIds.length,
      blockedBundles,
    });
  }

  if (intent === "toggleStatus") {
    const id = formData.get("id") as string;
    const bundle = await db.bundle.findFirst({
      where: { id, shop: session.shop },
    });
    if (bundle) {
      const limitError =
        bundle.status === "ACTIVE" ? null : await activationLimitError(session.shop, [id]);
      if (limitError) return limitReached(limitError);

      await db.bundle.update({
        where: { id },
        data: { status: bundle.status === "ACTIVE" ? "PAUSED" : "ACTIVE" },
      });
      await syncDiscountAfterChange(admin, session.shop);
      // Standalone bundles are real Shopify products — mirror the status there too.
      const failed = await syncStandaloneBundleStatus(admin, session.shop, [
        id,
      ]);
      if (failed.length > 0) {
        return json<BundleActionData>({
          success: true,
          deletedCount: 0,
          blockedBundles: [],
          warning: STANDALONE_STATUS_WARNING,
        });
      }
    }
  }

  // ✅ NEW: Bulk status update
  if (intent === "bulkStatus") {
    const ids = JSON.parse(formData.get("ids") as string) as string[];
    const status = formData.get("status") as string; // "ACTIVE" ya "PAUSED"

    if (status === "ACTIVE") {
      const limitError = await activationLimitError(session.shop, ids);
      if (limitError) return limitReached(limitError);
    }

    await db.bundle.updateMany({
      where: {
        id: { in: ids },
        shop: session.shop, // ✅ Security: sirf apni shop ke bundles
      },
      data: { status },
    });

    await syncDiscountAfterChange(admin, session.shop);

    const failed = await syncStandaloneBundleStatus(admin, session.shop, ids);
    if (failed.length > 0) {
      return json<BundleActionData>({
        success: true,
        deletedCount: 0,
        blockedBundles: [],
        warning: STANDALONE_STATUS_WARNING,
      });
    }
  }

  return json<BundleActionData>({
    success: true,
    deletedCount: 0,
    blockedBundles: [],
  });
};

type ConfirmAction = "ACTIVE" | "PAUSED" | "delete";

const plural = (count: number) => `${count} bundle${count === 1 ? "" : "s"}`;

const confirmText = (action: ConfirmAction, count: number) =>
  ({
    ACTIVE: {
      title: `Activate ${plural(count)}?`,
      body: "Activated bundles will start applying discounts immediately on your store.",
      button: "Activate",
    },
    PAUSED: {
      title: `Pause ${plural(count)}?`,
      body: "Paused bundles will stop applying discounts until activated again.",
      button: "Pause",
    },
    delete: {
      title: `Delete ${plural(count)}?`,
      body: `This can't be undone. The ${count === 1 ? "bundle" : "bundles"} will be permanently deleted.`,
      button: "Delete",
    },
  })[action];

export default function BundlesList() {
  const { bundles, total, page, search, status, counts, hasBundles, bundlePlans, canBulk } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigate = useNavigate();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchValue, setSearchValue] = useState(search);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ action: ConfirmAction; ids: string[] }>({
    action: "delete",
    ids: [],
  });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [successDismissed, setSuccessDismissed] = useState(false);
  const [blockedDismissed, setBlockedDismissed] = useState(false);
  const totalPages = Math.ceil(total / PAGE_SIZE);

  // Show the banners again for every new action response.
  useEffect(() => {
    setSuccessDismissed(false);
    setBlockedDismissed(false);
  }, [actionData]);

  // Never keep bundles selected that are no longer on screen.
  useEffect(() => setSelectedIds([]), [page, search, status]);

  // Follow the URL, unless the merchant is still typing.
  useEffect(() => {
    if (!searchTimer.current) setSearchValue(search);
  }, [search]);

  const stopSearchTimer = () => {
    clearTimeout(searchTimer.current);
    searchTimer.current = undefined;
  };
  useEffect(() => stopSearchTimer, []);

  const show = (next: { search?: string; status?: string; page?: number }) => {
    stopSearchTimer();
    const values = { search: searchValue, status, page: 1, ...next };
    const params = new URLSearchParams(searchParams);
    params.delete("index");
    const set = (key: string, value: string) =>
      value ? params.set(key, value) : params.delete(key);
    set("search", values.search);
    set("status", values.status === "ALL" ? "" : values.status);
    set("page", values.page > 1 ? String(values.page) : "");
    setSearchParams(params, { replace: true });
  };

  const handleSearchChange = (value: string) => {
    setSearchValue(value);
    stopSearchTimer();
    searchTimer.current = setTimeout(() => show({ search: value }), 400);
  };

  const clearSearch = () => {
    setSearchValue("");
    show({ search: "" });
  };

  const askConfirm = (action: ConfirmAction, ids: string[]) => {
    setConfirm({ action, ids });
    setConfirmOpen(true);
  };

  const handleConfirm = () => {
    const { action, ids } = confirm;
    const formData = new FormData();
    formData.set("intent", action === "delete" ? "delete" : "bulkStatus");
    formData.set("ids", JSON.stringify(ids));
    if (action !== "delete") formData.set("status", action);
    submit(formData, { method: "post" });
    setConfirmOpen(false);
    setSelectedIds([]);
  };

  const toggleSelect = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  // One bundle at a time works on every plan.
  const bulkLocked = !canBulk && selectedIds.length > 1;
  const allSelected = bundles.length > 0 && selectedIds.length === bundles.length;
  const toggleAll = () => setSelectedIds(allSelected ? [] : bundles.map((b) => b.id));

  const createButton = (
    <Button variant="primary" size="large" icon={PlusIcon} onClick={() => navigate("/app/bundles/new")}>
      Create bundle
    </Button>
  );
  const modalText = confirmText(confirm.action, confirm.ids.length);

  return (
    <Page>
      <style dangerouslySetInnerHTML={{ __html: editorCss + listCss }} />
      <div className="bl">
        <div className="bl-top">
          <h1>Bundles</h1>
          {hasBundles && createButton}
        </div>

        {actionData?.warning && !blockedDismissed && (
          <Banner tone="warning" onDismiss={() => setBlockedDismissed(true)}>
            <p>{actionData.warning}</p>
          </Banner>
        )}

        {actionData?.blockedBundles &&
          actionData.blockedBundles.length > 0 &&
          !blockedDismissed && (
            <Banner
              title={`${plural(actionData.blockedBundles.length)} could not be deleted`}
              tone="warning"
              onDismiss={() => setBlockedDismissed(true)}
            >
              <BlockStack gap="200">
                {actionData.blockedBundles.map((b) => (
                  <Text as="p" key={b.id}>
                    <strong>{b.name}</strong> is linked to order
                    {b.orders.length !== 1 ? "s" : ""}:{" "}
                    {b.orders.map((o) => o.orderNumber || o.shopifyOrderId).join(", ")}.
                    Pause this bundle instead of deleting it.
                  </Text>
                ))}
              </BlockStack>
            </Banner>
          )}

        {actionData?.success && actionData.deletedCount > 0 && !successDismissed && (
          <Banner
            title={`${plural(actionData.deletedCount)} deleted`}
            tone="success"
            onDismiss={() => setSuccessDismissed(true)}
          />
        )}

        {!hasBundles ? (
          <FirstBundle createButton={createButton} />
        ) : (
          <div className="be-card bl-list">
            <div className="bl-bar">
              <div className="bl-tabs" role="group" aria-label="Filter by status">
                {(["ALL", "ACTIVE", "PAUSED"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="bl-tab"
                    aria-pressed={status === value}
                    onClick={() => show({ status: value })}
                  >
                    {{ ALL: "All", ACTIVE: "Active", PAUSED: "Paused" }[value]} {counts[value]}
                  </button>
                ))}
              </div>
              <form
                className="bl-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  show({});
                }}
              >
                <TextField
                  label="Search by bundle name"
                  labelHidden
                  placeholder="Search by bundle name"
                  value={searchValue}
                  onChange={handleSearchChange}
                  clearButton
                  onClearButtonClick={clearSearch}
                  autoComplete="off"
                  prefix={<Icon source={SearchIcon} tone="subdued" />}
                />
              </form>
            </div>

            {bundles.length === 0 ? (
              <div className="bl-none">
                <Text as="h2" variant="headingMd">
                  {`No ${status === "ALL" ? "" : `${status.toLowerCase()} `}bundles`}
                  {search && ` found for "${search}"`}
                </Text>
                <Button
                  onClick={() => {
                    setSearchValue("");
                    show({ search: "", status: "ALL" });
                  }}
                >
                  Show all bundles
                </Button>
              </div>
            ) : (
              <>
                <div className={`bl-row bl-row--head${selectedIds.length ? " bl-row--selected" : ""}`}>
                  <Checkbox
                    label="Select all bundles on this page"
                    labelHidden
                    checked={allSelected ? true : selectedIds.length ? "indeterminate" : false}
                    onChange={toggleAll}
                  />
                  {selectedIds.length > 0 ? (
                    <div className="bl-bulk">
                      <strong>{selectedIds.length} selected</strong>
                      <Button disabled={bulkLocked} onClick={() => askConfirm("ACTIVE", selectedIds)}>Activate</Button>
                      <Button disabled={bulkLocked} onClick={() => askConfirm("PAUSED", selectedIds)}>Pause</Button>
                      <Button tone="critical" disabled={bulkLocked} onClick={() => askConfirm("delete", selectedIds)}>
                        Delete
                      </Button>
                      {bulkLocked && (
                        <span className="bl-locked">
                          <EditorIcon d={EDITOR_ICONS.lock} />
                          Change several at once with Pro
                          <Button onClick={() => navigate("/app/billing")}>Upgrade</Button>
                        </span>
                      )}
                    </div>
                  ) : (
                    <>
                      <span>Bundle</span>
                      <span>Status</span>
                      <span>Applies to</span>
                      <span>Type</span>
                      <span>Created</span>
                    </>
                  )}
                </div>

                {bundles.map((bundle) => {
                  const type = BUNDLE_TYPES[bundle.bundleType] ?? BUNDLE_TYPES.VOLUME_DISCOUNT;
                  const editPath = getBundleEditPath(bundle);
                  const active = bundle.status === "ACTIVE";
                  return (
                    <div className="bl-row" key={bundle.id}>
                      <Checkbox
                        label={`Select ${bundle.name}`}
                        labelHidden
                        checked={selectedIds.includes(bundle.id)}
                        onChange={() => toggleSelect(bundle.id)}
                      />
                      <div className="bl-name">
                        <span className="be-chip"><EditorIcon d={type.icon} /></span>
                        <div>
                          <div className="bl-name__line">
                            <Text as="span" fontWeight="semibold">
                              <Link url={editPath} monochrome removeUnderline>
                                {bundle.name}
                              </Link>
                            </Text>
                            <BundlePlanBadge plan={bundlePlans[bundle.id]} />
                          </div>
                          <Text as="span" variant="bodySm" tone="subdued">
                            {bundleSummary(bundle)}
                          </Text>
                        </div>
                      </div>
                      <div className="bl-status">
                        <Badge tone={active ? "success" : "warning"}>
                          {active ? "Active" : "Paused"}
                        </Badge>
                      </div>
                      <div className="bl-applies">
                        {bundle.bundleType === "STANDALONE_BUNDLE"
                          ? "Bundle page"
                          : bundle.productSelectionType === "ALL_PRODUCTS"
                            ? "All products"
                            : "Specific products"}
                      </div>
                      <div className="bl-type">{type.label}</div>
                      {/* The server may be in another time zone than the merchant. */}
                      <div className="bl-date" suppressHydrationWarning>
                        {new Date(bundle.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </div>
                      <div className="bl-menu">
                        <Popover
                          active={openMenuId === bundle.id}
                          onClose={() => setOpenMenuId(null)}
                          activator={
                            <Button
                              variant="tertiary"
                              icon={MenuHorizontalIcon}
                              accessibilityLabel={`More actions for ${bundle.name}`}
                              onClick={() =>
                                setOpenMenuId(openMenuId === bundle.id ? null : bundle.id)
                              }
                            />
                          }
                        >
                          <ActionList
                            items={[
                              {
                                content: "Edit",
                                onAction: () => {
                                  setOpenMenuId(null);
                                  navigate(editPath);
                                },
                              },
                              {
                                content: "Delete",
                                destructive: true,
                                onAction: () => {
                                  setOpenMenuId(null);
                                  askConfirm("delete", [bundle.id]);
                                },
                              },
                            ]}
                          />
                        </Popover>
                      </div>
                    </div>
                  );
                })}

                {totalPages > 1 && (
                  <div className="bl-pages">
                    <Pagination
                      label={`Page ${page} of ${totalPages}`}
                      hasPrevious={page > 1}
                      hasNext={page < totalPages}
                      onPrevious={() => show({ page: page - 1 })}
                      onNext={() => show({ page: page + 1 })}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={modalText.title}
        primaryAction={{
          content: modalText.button,
          onAction: handleConfirm,
          destructive: confirm.action === "delete",
        }}
        secondaryActions={[{ content: "Cancel", onAction: () => setConfirmOpen(false) }]}
      >
        <Modal.Section>
          <Text as="p">{modalText.body}</Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}

const EXAMPLE_OFFERS = [
  { quantity: 2, percent: 10, before: "$200.00", after: "$180.00" },
  { quantity: 3, percent: 15, before: "$300.00", after: "$255.00" },
  { quantity: 4, percent: 20, before: "$400.00", after: "$320.00" },
];

/** Shown until the shop has its first bundle. */
function FirstBundle({ createButton }: { createButton: ReactNode }) {
  return (
    <>
      <div className="be-card bl-first">
        <div className="bl-first__text">
          <h2>Sell more with your first bundle</h2>
          <p>Show an offer on your product page and customers will see what they save.</p>
          <ul>
            {[
              "Discount is applied automatically at checkout",
              "Works with one product or your whole shop",
              "Pause or change it at any time",
            ].map((text) => (
              <li key={text}>
                <EditorIcon d={EDITOR_ICONS.check} />
                {text}
              </li>
            ))}
          </ul>
          {createButton}
        </div>
        <div className="bl-example">
          <div className="bl-example__card" role="img" aria-label="Example of an offer on a product page">
            <div className="bl-product">
              <span><EditorIcon d={EDITOR_ICONS.image} /></span>
              <div>
                <strong>Your product</strong>
                <div>$100.00</div>
              </div>
            </div>
            {EXAMPLE_OFFERS.map((offer) => (
              <div className="bl-offer" key={offer.quantity}>
                <i />
                <div>
                  <strong>Buy {offer.quantity}</strong>
                  <span className="be-save">Save {offer.percent}%</span>
                </div>
                <div className="bl-offer__price">
                  <strong>{offer.after}</strong>
                  <s>{offer.before}</s>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <h2 className="bl-types__title">Or start with an offer type</h2>
      <div className="bl-types">
        {Object.entries(BUNDLE_TYPES).map(([type, { label, hint, icon }]) => (
          <RouterLink key={type} to={getNewBundlePath(type)} className="be-card">
            <span className="be-chip"><EditorIcon d={icon} /></span>
            <span>
              <strong>{label}</strong>
              <span>{hint}</span>
            </span>
            <EditorIcon d={EDITOR_ICONS.chevron} />
          </RouterLink>
        ))}
      </div>
    </>
  );
}

const listCss = `
.bl { --p-color-text-link: #4b22c9; display: grid; gap: 16px; padding-top: 8px; color: #303030; }
.bl .Polaris-Button--variantPrimary { background: #4b22c9; box-shadow: none; }
.bl .Polaris-Button--variantPrimary:hover { background: #3d1aa8; }
.bl-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; }
.bl-top h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 650; }
.bl-list { min-width: 0; }
.bl-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; }
.bl-tabs { display: flex; gap: 6px; }
.bl-tab { padding: 6px 12px; border: 0; border-radius: 8px; background: none; font: inherit; font-weight: 550; color: #616161; white-space: nowrap; cursor: pointer; }
.bl-tab:hover { background: #f6f6f8; }
.bl-tab[aria-pressed="true"] { background: #f1eefc; color: #4b22c9; }
.bl-tab:focus-visible { outline: 2px solid #4b22c9; outline-offset: 1px; }
.bl-search { width: 270px; }
.bl-row { display: grid; grid-template-columns: 20px minmax(0, 2.3fr) minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1.3fr) minmax(0, 1.1fr) 32px; gap: 16px; align-items: center; padding: 13px 20px; border-top: 1px solid #eeeef1; }
.bl-row:not(.bl-row--head):hover { background: #fafafb; }
.bl-row:last-child { border-radius: 0 0 14px 14px; }
.bl-row--head { min-height: 48px; padding-block: 8px; background: #fafafb; color: #616161; font-size: 13px; }
.bl-bulk { grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: #303030; }
.bl-bulk strong { margin-right: 6px; }
.bl-locked { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; color: #4a1fd0; font-weight: 600; }
.bl-locked svg { width: 15px; height: 15px; flex-shrink: 0; }
.bl-name { display: flex; align-items: center; gap: 12px; min-width: 0; }
.bl-name > div { min-width: 0; overflow-wrap: anywhere; }
.bl-name__line { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; }
.bl-date { color: #616161; }
.bl-menu, .bl-menu > div { display: flex; justify-content: flex-end; }
.bl-none { display: grid; justify-items: center; gap: 14px; padding: 56px 20px; border-top: 1px solid #eeeef1; text-align: center; overflow-wrap: anywhere; }
.bl-pages { display: flex; justify-content: center; padding: 12px 20px; border-top: 1px solid #eeeef1; }
.bl-first { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 500px); overflow: hidden; font-size: 14px; }
.bl-first__text { align-self: center; padding: 40px 40px 40px 44px; }
.bl-first h2 { margin: 0; font-size: 28px; line-height: 36px; font-weight: 650; letter-spacing: -0.4px; }
.bl-first h2 + p { max-width: 430px; margin: 10px 0 0; font-size: 15px; line-height: 23px; color: #616161; }
.bl-first ul { margin: 20px 0 26px; padding: 0; list-style: none; }
.bl-first li { display: flex; align-items: center; gap: 10px; margin: 11px 0; }
.bl-first li svg { width: 18px; height: 18px; flex-shrink: 0; color: #0c7a43; }
.bl-first .Polaris-Button { padding: 10px 18px; }
.bl-example { padding: 30px 50px; background: linear-gradient(150deg, #efebfd, #ddd4fa); }
.bl-example__card { padding: 18px 20px; border-radius: 14px; background: #fff; box-shadow: 0 14px 34px rgba(75, 34, 201, 0.13); }
.bl-product { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; color: #616161; }
.bl-product strong { font-size: 15px; color: #303030; }
.bl-product > span { display: grid; place-items: center; width: 60px; height: 60px; flex-shrink: 0; border-radius: 10px; background: linear-gradient(145deg, #eceaf4, #dcd8ea); color: #9a93b8; }
.bl-product svg { width: 24px; height: 24px; }
.bl-offer { display: flex; align-items: center; gap: 12px; margin-top: 10px; padding: 12px 14px; border: 1px solid #dedee4; border-radius: 10px; }
.bl-offer strong { display: block; }
.bl-offer .be-save { display: inline-block; margin-top: 3px; padding: 1px 8px; font-size: 12px; }
.bl-offer i { width: 16px; height: 16px; flex-shrink: 0; border: 1.5px solid #a5a5ae; border-radius: 50%; background: #fff; }
.bl-offer__price { margin-left: auto; text-align: right; }
.bl-offer s { font-size: 12.5px; color: #616161; }
.bl-product + .bl-offer { border-color: #4b22c9; background: #f8f6ff; box-shadow: inset 0 0 0 0.5px #4b22c9; }
.bl-product + .bl-offer i { border: 5px solid #4b22c9; }
.bl-types__title { margin: 8px 0 -4px; font-size: 16px; line-height: 24px; font-weight: 650; }
.bl-types { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.bl-types a { display: flex; align-items: center; gap: 14px; padding: 16px; font-size: 14px; color: inherit; text-decoration: none; transition: border-color 0.15s ease; }
.bl-types a:hover { border-color: #4b22c9; }
.bl-types a:focus-visible { outline: 2px solid #4b22c9; outline-offset: 1px; }
.bl-types a > span:nth-child(2) { min-width: 0; }
.bl-types strong { display: block; }
.bl-types strong + span { font-size: 13px; color: #616161; }
.bl-types a > svg { width: 18px; height: 18px; flex-shrink: 0; margin-left: auto; color: #8a8a8a; }
@media (max-width: 900px) {
  .bl-first { grid-template-columns: minmax(0, 1fr); }
  .bl-first__text { padding: 28px; }
  .bl-types { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bl-row { grid-template-columns: 20px minmax(0, 1fr) auto 32px; gap: 4px 12px; }
  .bl-row--head > span:not(:first-child):not(:nth-child(2)) { display: none; }
  .bl-applies { display: none; }
  .bl-menu { grid-area: 1 / 4; }
  .bl-type, .bl-date { grid-row: 2; font-size: 13px; color: #616161; }
  .bl-type { grid-column: 2; padding-left: 50px; }
  .bl-status { justify-self: end; }
  .bl-date { grid-column: 3 / -1; text-align: right; }
}
@media (max-width: 600px) {
  .bl { padding: 12px 12px 0; }
  .bl-bar { flex-direction: column; align-items: stretch; padding: 12px; }
  .bl-search { width: auto; }
  .bl-row { padding-inline: 12px; }
  .bl-first__text { padding: 20px; }
  .bl-first h2 { font-size: 23px; line-height: 30px; }
  .bl-example { padding: 20px; }
  .bl-types { grid-template-columns: minmax(0, 1fr); gap: 10px; }
}
`;
