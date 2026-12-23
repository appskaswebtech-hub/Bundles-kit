import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useLoaderData,
  useNavigate,
  useSubmit,
  useSearchParams,
  useActionData,
} from "@remix-run/react";
import { useState, useCallback, useEffect } from "react";
import { Modal, TextContainer } from "@shopify/polaris";
import {
  Page,
  Layout,
  Text,
  Card,
  BlockStack,
  Box,
  InlineStack,
  Badge,
  EmptyState,
  Button,
  TextField,
  Pagination,
  Checkbox,
  Banner,
  Icon,
  Select,
  Popover,
  ActionList,
  InlineGrid,
} from "@shopify/polaris";
import {
  PlusIcon,
  LockIcon,
  FilterIcon,
  MenuHorizontalIcon,
  ImageIcon,
  MagicIcon,
  ClockIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { BundlePlanBadge } from "../components/BundlePlanBadge";
import { getBundlePlans } from "../utils/bundlePlan.server";
import db from "../db.server";
import { activationLimitError } from "../utils/planLimit.server";
import { bundleSummary, bundleSummaryCount } from "../utils/bundleSummary";
import { getBundleEditPath, getBundleLogoByType } from "../utils/bundleRoutes";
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
  const page = parseInt(url.searchParams.get("page") || "1");

  const where: any = { shop };
  if (search) {
    where.name = { contains: search };
  }

  const [bundles, total] = await Promise.all([
    db.bundle.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        quantityBreaks: true,
        _count: bundleSummaryCount,
      },
    }),
    db.bundle.count({ where }),
  ]);

  const bundlePlans = await getBundlePlans(admin, shop, bundles);

  return json({ bundles, total, page, search, bundlePlans });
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

export default function BundlesList() {
  // const { bundles, total, page, search } = useLoaderData<typeof loader>();

  const data = useLoaderData<typeof loader>();
  const { bundles, total, page, search, bundlePlans } = data;
  const actionData = useActionData<typeof action>();
  const navigate = useNavigate();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchValue, setSearchValue] = useState(search);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // existing states ke neeche add karo
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    action: "ACTIVE" | "PAUSED" | "delete" | null;
    title: string;
    body: string;
    confirmLabel: string;
  }>({
    open: false,
    action: null,
    title: "",
    body: "",
    confirmLabel: "",
  });
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [successDismissed, setSuccessDismissed] = useState(false);
  const [blockedDismissed, setBlockedDismissed] = useState(false);

  // A new action response means a fresh delete just happened — show its
  // banners again even if the previous ones were dismissed.
  useEffect(() => {
    setSuccessDismissed(false);
    setBlockedDismissed(false);
  }, [actionData]);

  const formatCreatedAt = (value: string) => {
    const date = new Date(value);
    return {
      date: date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      time: date.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }),
    };
  };

  const visibleBundles = bundles.filter(
    (b: any) => statusFilter === "ALL" || (b.status === "ACTIVE" ? "ACTIVE" : "PAUSED") === statusFilter,
  );

  const handleSearch = useCallback(() => {
    const params = new URLSearchParams();
    if (searchValue) params.set("search", searchValue);
    params.set("page", "1");
    setSearchParams(params);
  }, [searchValue, setSearchParams]);

  const openConfirm = (action: "ACTIVE" | "PAUSED" | "delete") => {
    if (!selectedIds.length) return;

    const config = {
      ACTIVE: {
        title: "Are you sure you want to activate the selected bundles?",
        body: "Activated bundles will start applying discounts immediately on your store.",
        confirmLabel: "Activate bundles",
      },
      PAUSED: {
        title: "Are you sure you want to pause the selected bundles?",
        body: "Paused bundles will stop applying discounts until activated again.",
        confirmLabel: "Pause bundles",
      },
      delete: {
        title: `Are you sure you want to delete ${selectedIds.length} bundle(s)?`,
        body: "This action cannot be undone. All selected bundles will be permanently deleted.",
        confirmLabel: "Delete bundles",
      },
    };

    setConfirmModal({ open: true, action, ...config[action] });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleAll = () => {
    if (selectedIds.length === bundles.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(bundles.map((b: any) => b.id));
    }
  };
  // ------------------------
  const handleConfirm = () => {
    const { action } = confirmModal;

    if (action === "delete") {
      const formData = new FormData();
      formData.set("intent", "delete");
      formData.set("ids", JSON.stringify(selectedIds));
      submit(formData, { method: "post" });
    } else if (action === "ACTIVE" || action === "PAUSED") {
      const formData = new FormData();
      formData.set("intent", "bulkStatus");
      formData.set("ids", JSON.stringify(selectedIds));
      formData.set("status", action);
      submit(formData, { method: "post" });
    }

    // Modal band karo + selection clear karo
    setConfirmModal({
      open: false,
      action: null,
      title: "",
      body: "",
      confirmLabel: "",
    });
    setSelectedIds([]);
  };
  // ------------------------
  const columnTemplate = "32px 2.2fr 1fr 1.2fr 1.2fr 1.2fr 90px";
  const bundleTypeImage = {
    "Volume discount": "/bundle-logo/Volume-discount.png",
    "Quantity breaks": "/bundle-logo/Quantity-break.png",
    "Classic bundle": "/bundle-logo/Classic-bundle.png",
    "Standalone product bundle": "/bundle-logo/Standalone-bundle.png",
  };

  return (
    <Page>
      <div className="nr-bundles-page">
        <style>{`

   .nr-bundles-page{
  max-width:100%;
  min-height:100dvh;
}

.nr-bundles-page .Polaris-InlineGrid > *{
  min-width:0;
}

.nr-bundles-page .Polaris-InlineGrid .Polaris-BlockStack{
  min-width:0;
}

.nr-bundles-page .Polaris-InlineGrid .Polaris-BlockStack .Polaris-Text--root{
  overflow-wrap:anywhere;
}

@media (max-width:1100px){

  .nr-bundles-page .Polaris-InlineGrid{
    grid-template-columns:32px minmax(0,2.2fr) 1fr 1.4fr 1.3fr 96px !important;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(4){
    display:none !important;
  }

}

@media (max-width:900px){

  .nr-bundles-page .Polaris-Layout__Section > .Polaris-BlockStack > :is(.Polaris-Card,.Polaris-ShadowBevel):first-child{
    overflow:hidden !important;
    overflow-x:hidden !important;
  }

  .nr-bundles-page .Polaris-Layout__Section > .Polaris-BlockStack > .Polaris-Card:first-child > .Polaris-BlockStack > .Polaris-Box:nth-child(n+2),
  .nr-bundles-page .Polaris-Box:has(> .Polaris-InlineGrid){
    min-width:0 !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> div[style*="min-width: 140"]) > .Polaris-Button{
    flex:0 0 auto !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> div[style*="min-width: 140"]) > div[style*="min-width: 140"]{
    flex:1 1 0 !important;
    min-width:0 !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> div[style*="min-width: 140"]) > .Polaris-Box{
    flex:1 1 100% !important;
    min-width:0 !important;
  }

}

@media (max-width:760px){

  .nr-bundles-page .Polaris-Box:has(> .Polaris-InlineGrid > .Polaris-Text--subdued){
    display:none !important;
  }

  .nr-bundles-page .Polaris-InlineGrid{
    display:flex !important;
    flex-wrap:wrap;
    align-items:center;
    gap:10px 16px !important;
  }

  .nr-bundles-page .Polaris-InlineGrid::before{
    content:"";
    order:4;
    flex:0 0 100%;
    height:0;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(1){
    order:1;
    flex:0 0 auto;
    align-self:flex-start;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(2){
    order:2;
    flex:1 1 0;
    min-width:0;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(7){
    order:3;
    flex:0 0 auto;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(3){
    order:5;
    flex:0 0 auto;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(4){
    display:flex !important;
    order:6;
    flex:0 0 auto;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(5){
    order:7;
    flex:0 0 auto;
  }

  .nr-bundles-page .Polaris-InlineGrid > :nth-child(6){
    order:8;
    flex:0 0 auto;
  }

  .nr-bundles-page .Polaris-InlineGrid img{
    width:44px !important;
    height:44px !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> .Polaris-Box[style*="bg-surface)"]){
    flex-wrap:wrap !important;
    gap:8px !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> .Polaris-Box[style*="bg-surface)"]) > .Polaris-Box{
    flex:1 1 auto;
    border-radius:10px !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> a.Polaris-Button[href]){
    flex-wrap:wrap !important;
    gap:14px !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> a.Polaris-Button[href]) > .Polaris-InlineStack{
    flex:1 1 100%;
    min-width:0;
    flex-wrap:nowrap !important;
  }

  .nr-bundles-page .Polaris-InlineStack:has(> a.Polaris-Button[href]) > a.Polaris-Button{
    width:100%;
  }

}

@media (max-width:600px){

  .nr-bundles-page > .Polaris-BlockStack > .Polaris-InlineStack:first-child > .Polaris-InlineStack{
    flex-wrap:nowrap !important;
    min-width:0;
  }

  .nr-bundles-page > .Polaris-BlockStack > .Polaris-InlineStack:first-child > .Polaris-InlineStack > .Polaris-BlockStack{
    min-width:0;
    flex:1 1 0;
  }

  .nr-bundles-page .Polaris-Box[style*="space-1200"]{
    padding:24px 12px !important;
  }

  .nr-bundles-page .Polaris-Pagination{
    width:100%;
    justify-content:center;
  }

}

@media (max-width:420px){

  .nr-bundles-page .Polaris-InlineGrid{
    gap:8px 12px !important;
  }

  .nr-bundles-page .Polaris-InlineGrid img{
    width:40px !important;
    height:40px !important;
  }

}


.nr-bundles-page{
  --nr-purple:#6332f3;
  --nr-purple-light:#8255f6;
  --nr-ink:#111020;
  --nr-muted:#666589;
  --nr-border:#e4e1fa;
  width:100%;
  min-height:100vh;
  padding:24px 0 50px;
  position:relative;
  isolation:isolate;
}

.Polaris-Page{
  max-width:1200px !important;
}

body{
  background:
    radial-gradient(circle at -5% 0%,rgba(126,92,255,.14),transparent 25%),
    radial-gradient(circle at 100% 0%,rgba(126,92,255,.12),transparent 23%),
    #fafbff !important;
        background-repeat: no-repeat !important;
}

.nr-bundles-page::before,
.nr-bundles-page::after{
  content:"";
  position:fixed;
  border-radius:50%;
  z-index:-1;
  pointer-events:none;
  background:radial-gradient(
    circle,
    rgba(118,78,246,.16),
    rgba(118,78,246,.05) 48%,
    transparent 70%
  );
}
span.Polaris-Icon.Polaris-Icon--toneMagic {
    width: 30px !IMPORTANT;
    height: 30px !important;
}
.nr-bundles-page::before{
  width:420px;
  height:420px;
  left:-230px;
  top:-190px;
}

.nr-bundles-page::after{
  width:390px;
  height:390px;
  right:-190px;
  top:-120px;
}

/* ================================
   HEADER
================================ */

.nr-bundles-page h1{
  font-size:32px !important;
  line-height:1.1 !important;
  font-weight:750 !important;
  letter-spacing:-.04em;
  color:var(--nr-ink);
}

.nr-bundles-page .Polaris-Text--subdued{
  color:var(--nr-muted);
}

.nr-bundles-page >
.Polaris-BlockStack >
.Polaris-InlineStack:first-child{
  padding:8px 0 18px;
}

.nr-bundles-page >
.Polaris-BlockStack >
.Polaris-InlineStack:first-child >
.Polaris-InlineStack >
.Polaris-Box{
  width:72px;
  height:72px;
  padding:0 !important;

  display:flex;
  align-items:center;
  justify-content:center;

  border-radius:18px !important;

  background:
    linear-gradient(
      145deg,
      #ffffff,
      #eee9ff
    ) !important;

  border:1px solid #e1dafd;

  box-shadow:
    0 10px 28px rgba(86,55,190,.12),
    inset 0 0 0 1px rgba(105,63,244,.04);
}

.nr-bundles-page >
.Polaris-BlockStack >
.Polaris-InlineStack:first-child >
.Polaris-InlineStack >
.Polaris-Box svg{
  width:30px;
  height:30px;
}

/* ================================
   CREATE BUTTON
================================ */

.nr-bundles-page .Polaris-Button--variantPrimary{
  min-height:52px;

  padding:0 28px;

  border:none;
  border-radius:13px;

  background:
    linear-gradient(
      135deg,
      #7348ef 0%,
      #6330f2 48%,
      #4f18ee 100%
    );

  box-shadow:
    0 10px 24px rgba(91,42,235,.28),
    inset 0 1px rgba(255,255,255,.25);

  font-size:15px;
  font-weight:700;

  transition:
    transform .2s ease,
    box-shadow .2s ease;
}

.nr-bundles-page .Polaris-Button--variantPrimary:hover{
  transform:translateY(-2px);

  box-shadow:
    0 14px 30px rgba(91,42,235,.34);
}

/* ================================
   CARDS
================================ */

.nr-bundles-page .Polaris-Card{
  border:1px solid var(--nr-border);

  border-radius:17px;

  background:
    rgba(255,255,255,.95);

  box-shadow:
    0 10px 35px rgba(72,55,135,.055);
}

/* ================================
   MAIN TABLE
================================ */

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child{
  overflow:hidden;
}

/* FILTER AREA */

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child >
.Polaris-BlockStack >
.Polaris-Box:first-child{

  padding:24px !important;

  background:
    linear-gradient(
      180deg,
      #ffffff,
      #fdfcff
    );
}

/* ================================
   SEARCH
================================ */

.nr-bundles-page .Polaris-TextField__Backdrop,
.nr-bundles-page .Polaris-Select__Backdrop{

  border:
    1px solid #ddd8f7 !important;

  border-radius:
    12px !important;

  box-shadow:
    0 5px 15px rgba(83,59,150,.055) !important;
}

.nr-bundles-page .Polaris-TextField__Input,
.nr-bundles-page .Polaris-Select__Content{
  min-height:46px;
}

.nr-bundles-page
.Polaris-TextField:focus-within
.Polaris-TextField__Backdrop{

  border-color:
    #8159f4 !important;

  box-shadow:
    0 0 0 3px rgba(101,54,244,.09) !important;
}

/* reference design has no separate search button */

.nr-bundles-page
.Polaris-TextField__ConnectedRight{
  display:none;
}

/* ================================
   FILTER BUTTON
================================ */

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child >
.Polaris-BlockStack >
.Polaris-Box:first-child
.Polaris-Button{

  min-height:46px;

  border-radius:12px;

  border-color:#ddd8f7;

  background:#ffffff;

  font-weight:650;
}

/* ================================
   TABLE HEADER
================================ */

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child >
.Polaris-BlockStack >
.Polaris-Box:nth-child(2){

  background:
    linear-gradient(
      90deg,
      #f7f5ff,
      #f4f2ff
    ) !important;

  border-top:
    1px solid #eeeaff;
}

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child >
.Polaris-BlockStack >
.Polaris-Box:nth-child(2)
.Polaris-Text--root{

  color:#66628d !important;

  font-size:12px !important;

  letter-spacing:.035em;

  font-weight:700 !important;
}

/* ================================
   TABLE ROW
================================ */

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child >
.Polaris-BlockStack >
.Polaris-Box:nth-child(n+3){

  background:#ffffff;

  padding-top:18px !important;
  padding-bottom:18px !important;

  transition:
    background .18s ease,
    box-shadow .18s ease;
}

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:first-child >
.Polaris-BlockStack >
.Polaris-Box:nth-child(n+3):hover{

  background:#fcfbff;

  box-shadow:
    inset 3px 0 #7141f1;
}

/* ================================
   PRODUCT IMAGE
================================ */

.nr-bundles-page img{

  border-radius:
    13px !important;

  background:
    linear-gradient(
      145deg,
      #effcf5,
      #e4f8ed
    ) !important;

  border:
    0 !important;

  padding:
    4px !important;
}

/* ================================
   BADGES
================================ */

.nr-bundles-page .Polaris-Badge{

  border-radius:
    999px;

  padding:
    3px 9px;

  font-weight:
    650;
}

/* ================================
   EDIT / PLAIN BUTTON
================================ */

.nr-bundles-page
.Polaris-Button--variantPlain{

  color:
    #5427e9;

  font-weight:
    650;

  border-radius:
    9px;
}

.nr-bundles-page
.Polaris-Button--variantPlain:hover{

  background:
    #f3efff;
}

/* ================================
   CHECKBOX
================================ */

.nr-bundles-page
.Polaris-Checkbox__Backdrop{

  border-radius:
    6px;

  border-color:
    #cfc9ee;
}

/* ================================
   FOOTER INFO CARD
================================ */

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:last-child{

  position:
    relative;

  overflow:
    hidden;

  background:
    linear-gradient(
      110deg,
      rgba(255,255,255,.98),
      rgba(249,247,255,.98)
    );

  border-color:
    #ded8fa;
}

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:last-child::before{

  content:"";

  position:absolute;

  width:180px;
  height:180px;

  left:-70px;
  top:-80px;

  border-radius:50%;

  background:
    radial-gradient(
      circle,
      rgba(119,74,247,.13),
      transparent 68%
    );

  pointer-events:none;
}

.nr-bundles-page
.Polaris-Layout__Section >
.Polaris-BlockStack >
.Polaris-Card:last-child
.Polaris-Button{

  min-height:
    44px;

  padding-inline:
    20px;

  border-radius:
    11px;

  border-color:
    #d9d2fa;

  color:
    #5124df;

  background:
    #ffffff;

  font-weight:
    700;
}

/* ================================
   PAGINATION
================================ */

.nr-bundles-page
.Polaris-Pagination{

  border-radius:
    12px;

  background:
    #faf9ff;

  padding:
    3px;
}

/* ================================
   MODAL
================================ */

.nr-bundles-page
.Polaris-Modal-Dialog__Modal{

  border-radius:
    18px;
}

/* ================================
   DESKTOP
================================ */

@media (min-width:901px){

  .nr-bundles-page
  div[style*="min-width: 320"]{

    min-width:
      430px !important;
  }

}

/* ================================
   TABLET
================================ */

@media (max-width:900px){

  .Polaris-Page{

    padding-inline:
      18px !important;
  }

  .nr-bundles-page{

    padding-top:
      12px;
  }

  /* header */

  .nr-bundles-page >
  .Polaris-BlockStack >
  .Polaris-InlineStack:first-child{

    flex-direction:
      column;

    align-items:
      stretch !important;

    gap:
      16px;
  }

  .nr-bundles-page >
  .Polaris-BlockStack >
  .Polaris-InlineStack:first-child >
  .Polaris-Button{

    width:
      100%;
  }

  /* filters */

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:first-child >
  .Polaris-BlockStack >
  .Polaris-Box:first-child >
  .Polaris-InlineStack{

    flex-wrap:
      wrap !important;
  }

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:first-child >
  .Polaris-BlockStack >
  .Polaris-Box:first-child >
  .Polaris-InlineStack > *{

    flex:
      1 1 100%;
  }

  .nr-bundles-page
  div[style*="min-width: 320"],

  .nr-bundles-page
  div[style*="min-width: 140"]{

    width:
      100%;

    min-width:
      0 !important;
  }

  /* TABLE SCROLL */

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:first-child{

    overflow-x:
      auto;

    -webkit-overflow-scrolling:
      touch;
  }

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:first-child >
  .Polaris-BlockStack >
  .Polaris-Box:nth-child(n+2){

    min-width:
      960px;
  }

}

/* ================================
   MOBILE
================================ */

@media (max-width:600px){

  .Polaris-Page{
    padding-inline:
      12px !important;
  }

  .nr-bundles-page{

    padding-bottom:
      30px;
  }

  .nr-bundles-page h1{

    font-size:
      27px !important;
  }

  /* header icon */

  .nr-bundles-page >
  .Polaris-BlockStack >
  .Polaris-InlineStack:first-child >
  .Polaris-InlineStack >
  .Polaris-Box{

    width:
      58px;

    height:
      58px;
  }

  .nr-bundles-page
  .Polaris-Card{

    border-radius:
      14px;
  }

  /* FOOTER CARD */

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:last-child >
  .Polaris-InlineStack{

    flex-wrap:
      wrap !important;

    gap:
      14px;
  }

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:last-child
  .Polaris-Button{

    width:
      100%;
  }

}

/* ================================
   SMALL MOBILE
================================ */

@media (max-width:420px){

  .nr-bundles-page h1{

    font-size:
      25px !important;
  }

  .nr-bundles-page
  .Polaris-Layout__Section >
  .Polaris-BlockStack >
  .Polaris-Card:first-child >
  .Polaris-BlockStack >
  .Polaris-Box:first-child{

    padding:
      16px !important;
  }

}

/* accessibility */

@media (prefers-reduced-motion:reduce){

  .nr-bundles-page *,
  .nr-bundles-page *::before,
  .nr-bundles-page *::after{

    transition:
      none !important;
  }

}
`}</style>

        <BlockStack gap="400">
          {/* Header */}

          <InlineStack align="space-between" blockAlign="start">
            <InlineStack gap="300" blockAlign="start">
              <Box
                background="bg-fill-magic-secondary"

                borderRadius="200"

                padding="200"
              >
                <Icon source={LockIcon} tone="magic" />
              </Box>

              <BlockStack gap="100">
                <Text as="h1" variant="headingLg">
                  Bundles
                </Text>

                <Text as="p" tone="subdued">
                  Create and edit bundles to boost your sales and increase
                  average order value.
                </Text>
              </BlockStack>
            </InlineStack>

            <Button
              variant="primary"

              icon={PlusIcon}

              onClick={() => navigate("/app/bundles/new")}
            >
              Create bundle
            </Button>
          </InlineStack>

          {actionData?.warning && !blockedDismissed && (
            <Banner tone="warning" onDismiss={() => setBlockedDismissed(true)}>
              <p>{actionData.warning}</p>
            </Banner>
          )}

          {/* Blocked bundles warning */}

          {actionData?.blockedBundles &&
            actionData.blockedBundles.length > 0 &&
            !blockedDismissed && (
              <Banner
                title={`${actionData.blockedBundles.length} bundle(s) could not be deleted`}

                tone="warning"

                onDismiss={() => setBlockedDismissed(true)}
              >
                <BlockStack gap="200">
                  {actionData.blockedBundles.map((b: any) => (
                    <Text as="p" key={b.id}>
                      <strong>{b.name}</strong> is linked to order
                      {b.orders.length !== 1 ? "s" : ""}:{" "}
                      {b.orders

                        .map((o: any) => o.orderNumber || o.shopifyOrderId)

                        .join(", ")}
                      . Pause this bundle instead of deleting it.
                    </Text>
                  ))}
                </BlockStack>
              </Banner>
            )}

          {actionData?.success &&
            actionData?.deletedCount > 0 &&
            !successDismissed && (
              <Banner
                title={`${actionData.deletedCount} bundle(s) deleted successfully`}

                tone="success"

                onDismiss={() => setSuccessDismissed(true)}
              />
            )}

          <Layout>
            <Layout.Section>
              <BlockStack gap="400">
                <Card padding="0">
                  <BlockStack gap="0">
                    {/* Search + Filters */}

                    <Box padding="400">
                      <InlineStack gap="200" blockAlign="center" wrap={false}>
                        <Box minWidth="0">
                          <div style={{ minWidth: 320 }}>
                            <TextField
                              label=""

                              labelHidden

                              placeholder="Search by bundle name..."

                              value={searchValue}

                              onChange={setSearchValue}

                              onClearButtonClick={() => {
                                setSearchValue("");

                                setSearchParams(new URLSearchParams());
                              }}

                              clearButton

                              autoComplete="off"

                              prefix={
                                <Icon source={FilterIcon} tone="subdued" />
                              }

                              connectedRight={
                                <Button onClick={handleSearch}>Search</Button>
                              }
                            />
                          </div>
                        </Box>

                        <Button icon={FilterIcon}>Filter</Button>

                        <div style={{ minWidth: 140 }}>
                          <Select
                            label=""

                            labelHidden

                            options={[
                              { label: "All status", value: "ALL" },

                              { label: "Active", value: "ACTIVE" },

                              { label: "Paused", value: "PAUSED" },
                            ]}

                            value={statusFilter}

                            onChange={setStatusFilter}
                          />
                        </div>
                      </InlineStack>
                    </Box>

                    {bundles.length === 0 ? (
                      <Box padding="1200">
                        <EmptyState
                          heading="No bundles found"

                          image=""

                          action={{
                            content: "Create bundle",

                            onAction: () => navigate("/app/bundles/new"),
                          }}
                        >
                          <p>
                            Create your first bundle to start offering
                            discounts.
                          </p>
                        </EmptyState>
                      </Box>
                    ) : (
                      <>
                        {/* Bulk action bar */}

                        {selectedIds.length > 0 && (
                          <Box
                            padding="300"

                            paddingInlineStart="400"

                            paddingInlineEnd="400"

                            background="bg-surface-secondary"
                          >
                            <InlineStack gap="0">
                              <Box
                                padding="300"

                                borderWidth="025"

                                borderColor="border"

                                background="bg-surface"

                                borderStartStartRadius="200"

                                borderEndStartRadius="200"
                              >
                                <InlineStack gap="200" blockAlign="center">
                                  <Checkbox
                                    label=""

                                    labelHidden

                                    checked

                                    onChange={() => {}}
                                  />

                                  <Text as="span" variant="bodyMd">
                                    {selectedIds.length} selected
                                  </Text>
                                </InlineStack>
                              </Box>

                              <Box
                                padding="300"

                                borderWidth="025"

                                borderColor="border"

                                background="bg-surface"
                              >
                                <Button
                                  variant="plain"

                                  onClick={() => openConfirm("ACTIVE")}
                                >
                                  Activate
                                </Button>
                              </Box>

                              <Box
                                padding="300"

                                borderWidth="025"

                                borderColor="border"

                                background="bg-surface"
                              >
                                <Button
                                  variant="plain"

                                  onClick={() => openConfirm("PAUSED")}
                                >
                                  Pause
                                </Button>
                              </Box>

                              <Box
                                padding="300"

                                borderWidth="025"

                                borderColor="border"

                                background="bg-surface"

                                borderStartEndRadius="200"

                                borderEndEndRadius="200"
                              >
                                <Button
                                  variant="plain"

                                  tone="critical"

                                  onClick={() => openConfirm("delete")}
                                >
                                  Delete
                                </Button>
                              </Box>
                            </InlineStack>
                          </Box>
                        )}

                        {/* Table header row */}

                        <Box
                          padding="300"

                          paddingInlineStart="400"

                          paddingInlineEnd="400"

                          background="bg-surface-secondary"
                        >
                          <InlineGrid
                            columns={columnTemplate}

                            gap="200"

                            alignItems="center"
                          >
                            <Checkbox
                              label=""

                              labelHidden

                              checked={
                                selectedIds.length === bundles.length &&
                                bundles.length > 0
                              }

                              onChange={toggleAll}
                            />

                            <Text
                              as="span"

                              variant="bodySm"

                              fontWeight="semibold"

                              tone="subdued"
                            >
                              BUNDLE NAME
                            </Text>

                            <Text
                              as="span"

                              variant="bodySm"

                              fontWeight="semibold"

                              tone="subdued"
                            >
                              STATUS
                            </Text>

                            <Text
                              as="span"

                              variant="bodySm"

                              fontWeight="semibold"

                              tone="subdued"
                            >
                              APPLIES TO
                            </Text>

                            <Text
                              as="span"

                              variant="bodySm"

                              fontWeight="semibold"

                              tone="subdued"
                            >
                              TYPE
                            </Text>

                            <Text
                              as="span"

                              variant="bodySm"

                              fontWeight="semibold"

                              tone="subdued"
                            >
                              CREATED
                            </Text>

                            <Text
                              as="span"

                              variant="bodySm"

                              fontWeight="semibold"

                              tone="subdued"

                              alignment="end"
                            >
                              ACTIONS
                            </Text>
                          </InlineGrid>
                        </Box>

                        {/* Bundle Rows */}

                        {visibleBundles.map((bundle: any) => {
                          const isStandalone =
                            bundle.bundleType === "STANDALONE_BUNDLE";

                          const isClassic =
                            bundle.bundleType === "CLASSIC_BUNDLE";

                          const isMixMatch =
                            bundle.bundleType === "MIX_MATCH" ||
                            bundle.bundleType === "TIERED_MIX_MATCH";

                          const isVolume =
                            !isStandalone &&
                            !isClassic &&
                            !isMixMatch &&
                            bundle.bundleType !== "QUANTITY_BREAKS";

                          const created = formatCreatedAt(bundle.createdAt);

                          const editPath = getBundleEditPath(bundle);

                          return (
                            <Box
                              key={bundle.id}

                              padding="300"

                              paddingInlineStart="400"

                              paddingInlineEnd="400"

                              borderBlockStartWidth="025"

                              borderColor="border"
                            >
                              <InlineGrid
                                columns={columnTemplate}

                                gap="200"

                                alignItems="center"
                              >
                                <Checkbox
                                  label=""

                                  labelHidden

                                  checked={selectedIds.includes(bundle.id)}

                                  onChange={() => toggleSelect(bundle.id)}
                                />

                                <InlineStack
                                  gap="200"

                                  blockAlign="center"

                                  wrap={false}
                                >
                                  <Box>
                                    <img
                                      src={
                                        getBundleLogoByType(bundle.bundleType) ||
                                        bundleTypeImage[
                                          bundle.name as keyof typeof bundleTypeImage
                                        ] ||
                                        "/bundle-logo/Standalone-bundle.png"
                                      }

                                      data-id=""

                                      alt={bundle.name}

                                      style={{
                                        width: "50px",

                                        height: "50px",

                                        objectFit: "contain",
                                      }}
                                    />
                                  </Box>

                                  <BlockStack gap="0">
                                    <Text
                                      as="span"

                                      variant="bodyMd"

                                      fontWeight="semibold"
                                    >
                                      {bundle.name}
                                    </Text>

                                    <Text
                                      as="span"

                                      variant="bodySm"

                                      tone="subdued"
                                    >
                                      {bundleSummary(bundle)}
                                    </Text>
                                  </BlockStack>

                                  <BundlePlanBadge plan={bundlePlans[bundle.id]} />
                                </InlineStack>

                                <InlineStack gap="150" blockAlign="center">
                                  <Box
                                    background={
                                      bundle.status === "ACTIVE"
                                        ? "bg-fill-success"
                                        : "bg-fill-warning"
                                    }

                                    borderRadius="full"

                                    minWidth="8px"

                                    maxWidth="8px"

                                    minHeight="8px"
                                  />

                                  <Text as="span" variant="bodySm">
                                    {bundle.status === "ACTIVE"
                                      ? "Active"
                                      : "Paused"}
                                  </Text>
                                </InlineStack>

                                <InlineStack gap="150" blockAlign="center">
                                  {/* <Icon source={ImageIcon} tone="subdued" /> */}

                                  <Text
                                    as="span"
                                    variant="bodySm"
                                    tone="subdued"
                                  >
                                    {isStandalone
                                      ? "Bundle page"
                                      : bundle.productSelectionType ===
                                          "ALL_PRODUCTS"
                                        ? "All products"
                                        : "Specific products"}
                                  </Text>
                                </InlineStack>

                                <Box>
                                  <Badge
                                    tone={
                                      isStandalone
                                        ? "success"
                                        : isMixMatch
                                          ? "attention"
                                        : isVolume
                                          ? "magic"
                                          : isClassic
                                            ? "info"
                                            : "success"
                                    }
                                  >
                                    {isStandalone
                                      ? "Standalone bundle"
                                      : bundle.bundleType === "TIERED_MIX_MATCH"
                                        ? "Tiered mix & match"
                                      : isMixMatch
                                        ? "Mix & match"
                                      : isVolume
                                        ? "Volume discount"
                                        : isClassic
                                          ? "Classic bundle"
                                          : "Quantity break"}
                                  </Badge>
                                </Box>

                                <InlineStack gap="150" blockAlign="center">
                                  {/* <Icon source={ClockIcon} tone="subdued" /> */}

                                  <BlockStack gap="0">
                                    <Text as="span" variant="bodySm">
                                      {created.date}
                                    </Text>

                                    <Text
                                      as="span"

                                      variant="bodySm"

                                      tone="subdued"
                                    >
                                      {created.time}
                                    </Text>
                                  </BlockStack>
                                </InlineStack>

                                <InlineStack
                                  gap="100"

                                  blockAlign="center"

                                  align="end"

                                  wrap={false}
                                >
                                  {/* <Button
                                    variant="plain"

                                    onClick={() => navigate(editPath)}
                                  >
                                    Edit
                                  </Button> */}

                                  <Popover
                                    active={openMenuId === bundle.id}

                                    onClose={() => setOpenMenuId(null)}

                                    activator={
                                      <Button
                                        variant="plain"

                                        icon={MenuHorizontalIcon}

                                        accessibilityLabel="More actions"

                                        onClick={() =>
                                          setOpenMenuId(
                                            openMenuId === bundle.id
                                              ? null
                                              : bundle.id,
                                          )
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

                                            setSelectedIds([bundle.id]);

                                            openConfirm("delete");
                                          },
                                        },
                                      ]}
                                    />
                                  </Popover>
                                </InlineStack>
                              </InlineGrid>
                            </Box>
                          );
                        })}

                        {/* Pagination */}

                        {totalPages > 1 && (
                          <Box padding="400">
                            <InlineStack align="center">
                              <Pagination
                                hasPrevious={page > 1}

                                hasNext={page < totalPages}

                                onPrevious={() => {
                                  const params = new URLSearchParams(
                                    searchParams,
                                  );

                                  params.set("page", String(page - 1));

                                  setSearchParams(params);
                                }}

                                onNext={() => {
                                  const params = new URLSearchParams(
                                    searchParams,
                                  );

                                  params.set("page", String(page + 1));

                                  setSearchParams(params);
                                }}
                              />
                            </InlineStack>
                          </Box>
                        )}
                      </>
                    )}
                  </BlockStack>
                </Card>

                {/* Footer info banner */}

                <Card>
                  <InlineStack
                    align="space-between"

                    blockAlign="center"

                    wrap={false}
                  >
                    <InlineStack gap="300" blockAlign="center">
                      <Box
                        background="bg-fill-magic-secondary"

                        borderRadius="200"

                        padding="200"
                      >
                        <Icon source={MagicIcon} tone="magic" />
                      </Box>

                      <BlockStack gap="050">
                        <Text as="h3" variant="headingSm">
                          Manage bundles easily
                        </Text>

                        <Text as="p" variant="bodySm" tone="subdued">
                          Create different bundle types and apply them to
                          products or collections to drive more sales.
                        </Text>
                      </BlockStack>
                    </InlineStack>

                    <Button url="https://help.shopify.com" external>
                      Learn more
                    </Button>
                  </InlineStack>
                </Card>
              </BlockStack>
            </Layout.Section>
          </Layout>
        </BlockStack>

        {/* Confirmation Modal */}

        <Modal
          open={confirmModal.open}

          onClose={() =>
            setConfirmModal({
              open: false,

              action: null,

              title: "",

              body: "",

              confirmLabel: "",
            })
          }

          title={confirmModal.title}

          primaryAction={{
            content: confirmModal.confirmLabel,

            onAction: handleConfirm,

            destructive: confirmModal.action === "delete", // delete pe red button
          }}

          secondaryActions={[
            {
              content: "No, I changed my mind",

              onAction: () =>
                setConfirmModal({
                  open: false,

                  action: null,

                  title: "",

                  body: "",

                  confirmLabel: "",
                }),
            },
          ]}
        >
          <Modal.Section>
            <TextContainer>
              <Text as="p">{confirmModal.body}</Text>
            </TextContainer>
          </Modal.Section>
        </Modal>
      </div>
    </Page>
  );
}
