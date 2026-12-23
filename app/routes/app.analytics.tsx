import { useEffect, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useFetcher,
  useLoaderData,
  useNavigate,
  useSearchParams,
} from "@remix-run/react";
import {
  Page,
  Card,
  BlockStack,
  InlineStack,
  InlineGrid,
  Text,
  Box,
  Button,
  Checkbox,
  Select,
  Icon,
  Badge,
  Tooltip,
  Divider,
} from "@shopify/polaris";
import {
  MoneyIcon,
  ChartVerticalIcon,
  LockIcon,
  ChartHistogramFullIcon,
  DiscountIcon,
  TargetIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { checkAppAccess } from "../utils/checkAccess.server";
import { formatMoney, type ShopCurrency } from "../utils/currency";
import { getShopCurrency } from "../utils/shopCurrency.server";

const PERIOD_OPTIONS = [
  { label: "Last 7 days", value: "7" },
  { label: "Last 14 days", value: "14" },
  { label: "Last 30 days", value: "30" },
];

const VALID_PERIODS = [7, 14, 30];

type OrderForStats = {
  id: string;
  totalPrice: unknown;
  shopifyCreatedAt: Date;
  bundleOrders: { bundleDiscount: unknown }[];
};

function toNumber(value: unknown): number {
  return value == null ? 0 : Number(value);
}

function computeStats(orders: OrderForStats[]) {
  const bundleOrders = orders.filter((o) => o.bundleOrders.length > 0);
  const discountOrders = bundleOrders.filter((o) =>
    o.bundleOrders.some((bo) => toNumber(bo.bundleDiscount) > 0),
  );

  const totalRevenue = bundleOrders.reduce(
    (sum, o) => sum + toNumber(o.totalPrice),
    0,
  );
  const totalDiscount = bundleOrders.reduce(
    (sum, o) =>
      sum +
      o.bundleOrders.reduce((s, bo) => s + toNumber(bo.bundleDiscount), 0),
    0,
  );
  const totalConversions = orders.length
    ? (bundleOrders.length / orders.length) * 100
    : 0;
  const averageOrderValue = bundleOrders.length
    ? totalRevenue / bundleOrders.length
    : 0;

  return {
    totalRevenue,
    averageOrderValue,
    totalConversions,
    totalDiscount,
    totalOrders: orders.length,
    bundleOrdersCount: bundleOrders.length,
    discountOrdersCount: discountOrders.length,
  };
}

function percentChange(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return ((current - previous) / previous) * 100;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;

  const { activePlan } = await checkAppAccess(admin, billing);
  


  const hasAnalyticsAccess = activePlan === "advanced";

  const storeCurrency = await getShopCurrency(admin, shop);

  const setting = await db.analyticsSetting.findUnique({ where: { shop } });
  const collectOrderData = setting?.collectOrderData ?? false;

  const url = new URL(request.url);
  const requestedPeriod = parseInt(url.searchParams.get("period") ?? "14", 10);
  const days = VALID_PERIODS.includes(requestedPeriod) ? requestedPeriod : 14;

  let stats = {
    totalRevenue: 0,
    averageOrderValue: 0,
    totalConversions: 0,
    totalDiscount: 0,
  };
  let statChanges = {
    totalRevenue: 0,
    averageOrderValue: 0,
    totalConversions: 0,
    totalDiscount: 0,
  };
  let orderSummary = {
    totalOrders: 0,
    bundleOrdersCount: 0,
    discountOrdersCount: 0,
    avgOrdersPerDay: 0,
  };
  let activity: { label: string; count: number; revenue: number }[] = [];

  if (hasAnalyticsAccess && collectOrderData) {
    const now = new Date();
    const startCurrent = new Date(now);
    startCurrent.setDate(startCurrent.getDate() - days);
    const startPrevious = new Date(startCurrent);
    startPrevious.setDate(startPrevious.getDate() - days);

    // Real stores essentially never place test orders, but every dev-store
    // checkout is marked isTest — only exclude them in production so local
    // testing isn't invisible on the dashboard.
    const excludeTestOrders = process.env.NODE_ENV === "production";

    const orders = await db.shopifyOrder.findMany({
      where: {
        shopDomain: shop,
        // Only sum orders placed in the shop's current currency so a past
        // currency switch doesn't mix e.g. USD and INR amounts together.
        currency: storeCurrency.currencyCode,
        ...(excludeTestOrders ? { isTest: false } : {}),
        shopifyCreatedAt: { gte: startPrevious, lte: now },
      },
      select: {
        id: true,
        totalPrice: true,
        shopifyCreatedAt: true,
        bundleOrders: { select: { bundleDiscount: true } },
      },
      orderBy: { shopifyCreatedAt: "asc" },
    });

    const currentOrders = orders.filter(
      (o) => o.shopifyCreatedAt >= startCurrent,
    );
    const previousOrders = orders.filter(
      (o) => o.shopifyCreatedAt < startCurrent,
    );

    const currentStats = computeStats(currentOrders);
    const previousStats = computeStats(previousOrders);

    stats = {
      totalRevenue: currentStats.totalRevenue,
      averageOrderValue: currentStats.averageOrderValue,
      totalConversions: currentStats.totalConversions,
      totalDiscount: currentStats.totalDiscount,
    };
    statChanges = {
      totalRevenue: percentChange(
        currentStats.totalRevenue,
        previousStats.totalRevenue,
      ),
      averageOrderValue: percentChange(
        currentStats.averageOrderValue,
        previousStats.averageOrderValue,
      ),
      totalConversions: percentChange(
        currentStats.totalConversions,
        previousStats.totalConversions,
      ),
      totalDiscount: percentChange(
        currentStats.totalDiscount,
        previousStats.totalDiscount,
      ),
    };
    orderSummary = {
      totalOrders: currentStats.totalOrders,
      bundleOrdersCount: currentStats.bundleOrdersCount,
      discountOrdersCount: currentStats.discountOrdersCount,
      avgOrdersPerDay: currentStats.totalOrders / days,
    };

    const buckets = new Map<string, { count: number; revenue: number }>();
    // One bucket per UTC date from the start of the period through today.
    const lastDay = now.toISOString().slice(0, 10);
    const day = new Date(startCurrent.toISOString().slice(0, 10));
    while (day.toISOString().slice(0, 10) <= lastDay) {
      buckets.set(day.toISOString().slice(0, 10), { count: 0, revenue: 0 });
      day.setUTCDate(day.getUTCDate() + 1);
    }
    for (const order of currentOrders) {
      if (order.bundleOrders.length === 0) continue;
      const key = order.shopifyCreatedAt.toISOString().slice(0, 10);
      const prev = buckets.get(key) ?? { count: 0, revenue: 0 };
      buckets.set(key, {
        count: prev.count + 1,
        revenue: prev.revenue + toNumber(order.totalPrice),
      });
    }
    activity = Array.from(buckets.entries()).map(([date, val]) => ({
      label: new Date(date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      count: val.count,
      revenue: val.revenue,
    }));
  }

  return json({
    hasAnalyticsAccess,
    collectOrderData,
    storeCurrency,
    period: String(days),
    stats,
    statChanges,
    orderSummary,
    activity,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;

  const { activePlan } = await checkAppAccess(admin, billing);
  if (activePlan !== "advanced") {
    return json(
      {
        success: false,
        error: "Upgrade to the Advanced plan to use analytics.",
      },
      { status: 403 },
    );
  }

  const formData = await request.formData();
  const collectOrderData = formData.get("collectOrderData") === "true";

  await db.analyticsSetting.upsert({
    where: { shop },
    create: { shop, collectOrderData },
    update: { collectOrderData },
  });

  return json({ success: true, collectOrderData });
};

const formatCurrency = (value: number, currency: ShopCurrency) =>
  formatMoney(value, currency);

const STAT_CARDS = [
  {
    key: "totalRevenue" as const,
    label: "Total Revenue",
    sub: "From bundle discount orders",
    icon: MoneyIcon,
    color: "#22c55e",
    bg: "#f0fdf4",
    format: (v: number, c: ShopCurrency) => formatCurrency(v, c),
  },
  {
    key: "averageOrderValue" as const,
    label: "Avg. Order Value",
    sub: "Per bundle discount order",
    icon: ChartVerticalIcon,
    color: "#8b5cf6",
    bg: "#f5f3ff",
    format: (v: number, c: ShopCurrency) => formatCurrency(v, c),
  },
  {
    key: "totalConversions" as const,
    label: "Bundle order rate",
    sub: "Share of all orders that include a bundle",
    icon: TargetIcon,
    color: "#f59e0b",
    bg: "#fffbeb",
    format: (v: number) => `${v.toFixed(2)}%`,
  },
  {
    key: "totalDiscount" as const,
    label: "Total Savings Given",
    sub: "Discount amount across all orders",
    icon: DiscountIcon,
    color: "#3b82f6",
    bg: "#eff6ff",
    format: (v: number, c: ShopCurrency) => formatCurrency(v, c),
  },
];

export default function Analytics() {
  const {
    hasAnalyticsAccess,
    collectOrderData,
    storeCurrency,
    period,
    stats,
    statChanges,
    orderSummary,
    activity,
  } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [collectChecked, setCollectChecked] = useState(collectOrderData);
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  const handlePeriodChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("period", value);
    navigate(`?${next.toString()}`, { replace: true });
  };

  const isSaving = fetcher.state !== "idle";
  const dirty = collectChecked !== collectOrderData;

  useEffect(() => {
    if (fetcher.data?.success && "collectOrderData" in fetcher.data) {
      setCollectChecked(fetcher.data.collectOrderData);
    }
  }, [fetcher.data]);

  const handleSave = () => {
    fetcher.submit(
      { collectOrderData: collectChecked ? "true" : "false" },
      { method: "post" },
    );
  };

  const visibleActivity = activity;
  const maxCount = Math.max(1, ...visibleActivity.map((a) => a.count));
  const statValues: Record<string, number> = {
    totalRevenue: stats.totalRevenue,
    averageOrderValue: stats.averageOrderValue,
    totalConversions: stats.totalConversions,
    totalDiscount: stats.totalDiscount,
  };
  const statChangeValues: Record<string, number> = statChanges;
  const showActivity = hasAnalyticsAccess && collectOrderData;

  return (
    <Page
      title="Analytics"

      subtitle="Track how your bundles are driving revenue"

      primaryAction={
        <Button
          variant="primary"

          loading={isSaving}

          disabled={!dirty}

          onClick={handleSave}
        >
          Save settings
        </Button>
      }
    >
      <div className="nr-analytics-page">
        <style>{`
      span.Polaris-Icon.Polaris-Icon--toneBase {
    height: 30px !important;
    width: 30px !important;
}
span.Polaris-Icon.Polaris-Icon--toneBase svg.Polaris-Icon__Svg {
    fill: #fff !important;
}
        .nr-analytics-page{
          --nr-purple:#6535f5;
          --nr-purple-2:#a54cf4;
          --nr-ink:#10101c;
          --nr-muted:#68678b;
          --nr-border:#e3e0f5;
          --nr-shadow:0 12px 34px rgba(65,52,120,.07);
          width:100%;padding-bottom:36px;position:relative;isolation:isolate;
        }
    body {
    background: radial-gradient(circle at -4% 2%,rgba(116,78,245,.14),transparent 24%),
            radial-gradient(circle at 103% 5%,rgba(142,91,247,.12),transparent 23%),
            #fafbff!important;
    background-repeat: no-repeat !important;
}
    
        .Polaris-Page{max-width:1200px!important}
        .nr-analytics-page::before,.nr-analytics-page::after{
          content:"";position:fixed;border-radius:50%;z-index:-1;pointer-events:none;
          background:radial-gradient(circle,rgba(117,76,246,.13),rgba(117,76,246,.04) 52%,transparent 70%);
        }
        .nr-analytics-page::before{width:390px;height:390px;left:-235px;bottom:-90px}
        .nr-analytics-page::after{width:390px;height:390px;right:-230px;bottom:-70px}

        .nr-analytics-page .Polaris-Card{
          border:1px solid var(--nr-border);border-radius:17px;background:rgba(255,255,255,.96);
          box-shadow:var(--nr-shadow);transition:.2s ease;
        }
        .nr-analytics-page .Polaris-Card:hover{box-shadow:0 16px 42px rgba(65,52,120,.09)}
        .nr-analytics-page .Polaris-Button{border-radius:11px}
        .nr-analytics-page .Polaris-Button--variantPrimary{
          background:linear-gradient(135deg,#7243f2,#5424e9);border-color:transparent;
          box-shadow:0 8px 20px rgba(91,45,228,.22);
        }
        .nr-analytics-page .Polaris-Badge{border-radius:999px;font-weight:650}
        .nr-analytics-page .Polaris-Divider{border-color:#ebe8f7}

        /* Upgrade banner */
        .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"]{
          min-height:102px;border-radius:17px!important;padding:20px 24px!important;position:relative;overflow:hidden;
          background:
            radial-gradient(circle at 8% 50%,rgba(255,255,255,.11),transparent 18%),
            linear-gradient(105deg,#6131f4 0%,#7e40f4 48%,#bc58f1 100%)!important;
          box-shadow:0 14px 30px rgba(103,49,235,.19);
        }
        .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"]::after{
          content:"";position:absolute;left:36%;right:10%;bottom:-20px;height:90px;opacity:.22;pointer-events:none;
          border-top:1px solid rgba(255,255,255,.8);border-radius:50% 50% 0 0;transform:rotate(-5deg);
        }
        .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"] > div:first-child > div:first-child{
          width:62px!important;height:62px!important;border-radius:15px!important;background:rgba(255,255,255,.14)!important;
          box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);
        }
        .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"] p:first-of-type{
          font-size:18px!important;line-height:1.25!important;
        }
        .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"] button{
          min-height:50px;border-radius:13px!important;padding-inline:24px!important;color:#5523e9!important;
          box-shadow:0 9px 20px rgba(54,20,135,.16);position:relative;z-index:2;
        }

        /* Data collection card */
        .nr-analytics-page .Polaris-Card:has(.Polaris-Checkbox){
          padding:20px!important;position:relative;overflow:hidden;
        }
        .nr-analytics-page .Polaris-Card:has(.Polaris-Checkbox) .Polaris-BlockStack{
          gap:14px!important;
        }
        .nr-analytics-page .Polaris-Card:has(.Polaris-Checkbox) > .Polaris-BlockStack > .Polaris-InlineStack:first-child::before{
          content:"";width:50px;height:50px;flex:0 0 50px;border-radius:14px;margin-right:14px;
          background:linear-gradient(145deg,#f4efff,#ebe5ff);
          box-shadow:inset 0 0 0 1px #eee9ff;
        }
        .nr-analytics-page .Polaris-Card:has(.Polaris-Checkbox) > .Polaris-BlockStack > p{
          background:#faf8ff;padding:10px 14px;border-radius:10px;
        }

        /* KPI cards */
        .nr-analytics-page .Polaris-InlineGrid{gap:18px!important}
        .nr-stat-card{
          min-height:200px;border-radius:17px!important;box-shadow:var(--nr-shadow);
          background:#fff!important;transition:transform .2s ease,box-shadow .2s ease!important;
        }
        .nr-stat-card:hover{transform:translateY(-3px);box-shadow:0 18px 38px rgba(56,42,110,.10)}
        .nr-stat-card:nth-child(1){background:radial-gradient(circle at 88% 14%,rgba(39,207,127,.10),transparent 25%),#fff!important}
        .nr-stat-card:nth-child(2){background:radial-gradient(circle at 88% 14%,rgba(118,66,245,.08),transparent 25%),#fff!important}
        .nr-stat-card:nth-child(3){background:radial-gradient(circle at 88% 14%,rgba(255,164,30,.10),transparent 25%),#fff!important}
        .nr-stat-card:nth-child(4){background:radial-gradient(circle at 88% 14%,rgba(55,139,255,.09),transparent 25%),#fff!important}
        .nr-stat-card>div:first-of-type{width:46px!important;height:46px!important;border-radius:13px!important}
        .nr-stat-card p{letter-spacing:-.01em}
        .nr-stat-card .Polaris-Text--headingLg{font-size:25px!important;font-weight:750!important;color:#10101c}

        /* Order activity */
        .nr-analytics-page .Polaris-BlockStack > .Polaris-Card:last-child{
          padding:20px!important;
        }
        .nr-analytics-page .Polaris-BlockStack > .Polaris-Card:last-child > .Polaris-BlockStack > .Polaris-InlineStack:first-child{
          padding-bottom:2px;
        }
        .nr-analytics-page .Polaris-Select__Backdrop{
          border:1px solid #dcd8f0!important;border-radius:12px!important;box-shadow:0 4px 12px rgba(61,45,119,.04)!important;
        }
        .nr-analytics-page .Polaris-Select__Content{min-height:46px}
        .nr-analytics-page .Polaris-BlockStack > .Polaris-Card:last-child > .Polaris-BlockStack > div[style*="height: 160"]{
          height:160px!important;border-radius:13px!important;background:
            radial-gradient(circle at 50% 45%,rgba(112,65,244,.05),transparent 20%),
            #fff!important;
          border:1px dashed #d9d5ec!important;
        }
        .nr-chart-wrap{
          margin-top:4px;padding:8px 4px 0;border-radius:14px;
          background:linear-gradient(180deg,rgba(104,66,232,.04),rgba(104,66,232,0) 75%);
        }
        .nr-chart-wrap svg{overflow:visible}

        /* Bottom order summary */
        .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]{
          border:1px solid #dfdcf1!important;border-radius:14px!important;box-shadow:0 5px 16px rgba(32,24,48,.035);
          margin-top:14px!important;
        }
        .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div{
          min-height:78px;padding:14px 16px!important;transition:background .18s ease;
        }
        .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div:hover{background:#faf9ff}
        .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div>div:first-child{
          width:44px!important;height:44px!important;border-radius:12px!important;
        }

        @media(max-width:1000px){
          .nr-analytics-page .Polaris-InlineGrid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
          .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]{grid-template-columns:repeat(2,minmax(0,1fr))!important}
          .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div:nth-child(2){border-right:0!important}
          .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div:nth-child(-n+2){border-bottom:1px solid #e5e1f3}
        }
        @media(max-width:700px){
          .Polaris-Page{padding-inline:14px!important}
          .nr-analytics-page{padding-bottom:22px}
          .nr-analytics-page .Polaris-InlineGrid{grid-template-columns:1fr!important}
          .nr-stat-card{min-height:180px}
          .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"]{
            flex-direction:column;align-items:stretch!important;padding:20px!important;
          }
          .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"] > div:first-child{
            align-items:flex-start!important;
          }
          .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"] button{width:100%;margin-top:4px}
          .nr-analytics-page .Polaris-Card:has(.Polaris-Checkbox) .Polaris-InlineStack{flex-wrap:wrap!important;row-gap:12px}
          .nr-chart-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
          .nr-chart-wrap svg{min-width:680px}
          .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]{grid-template-columns:1fr!important}
          .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div{
            border-right:0!important;border-bottom:1px solid #e5e1f3;
          }
          .nr-analytics-page div[style*="grid-template-columns: repeat(4, 1fr)"]>div:last-child{border-bottom:0}
        }
        @media(max-width:480px){
          .Polaris-Page{padding-inline:10px!important}
          .nr-stat-card{padding:17px!important}
          .nr-analytics-page > .Polaris-BlockStack > div:first-child[style*="linear-gradient"] > div:first-child > div:first-child{
            width:48px!important;height:48px!important;flex:0 0 48px;
          }
          .nr-analytics-page .Polaris-Card{border-radius:14px}
          .nr-analytics-page .Polaris-BlockStack > .Polaris-Card:last-child > .Polaris-BlockStack > .Polaris-InlineStack:first-child{
            flex-direction:column;align-items:stretch!important;gap:12px;
          }
          .nr-analytics-page .Polaris-BlockStack > .Polaris-Card:last-child .Polaris-Box{width:100%;max-width:none!important}
        }
        @media(prefers-reduced-motion:reduce){
          .nr-analytics-page *,.nr-analytics-page *::before,.nr-analytics-page *::after{transition:none!important}
        }

        `}</style>

        <BlockStack gap="500">
          {/* Upgrade banner */}

          {!hasAnalyticsAccess && (
            <div
              style={{
                background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",

                borderRadius: 12,

                padding: "20px 24px",

                display: "flex",

                alignItems: "center",

                justifyContent: "space-between",

                gap: 16,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div
                  style={{
                    width: 40,

                    height: 40,

                    borderRadius: 10,

                    background: "rgba(255,255,255,0.2)",

                    display: "flex",

                    alignItems: "center",

                    justifyContent: "center",
                  }}
                >
                  <Icon source={LockIcon} tone="base" />
                </div>

                <div>
                  <p
                    style={{
                      margin: 0,

                      color: "#fff",

                      fontWeight: 700,

                      fontSize: 15,
                    }}
                  >
                    Analytics requires the Advanced plan
                  </p>

                  <p
                    style={{
                      margin: "2px 0 0",

                      color: "rgba(255,255,255,0.8)",

                      fontSize: 13,
                    }}
                  >
                    Unlock full revenue tracking, bundle order rate, and activity
                    charts.
                  </p>
                </div>
              </div>

              <button
                onClick={() => navigate("/app/billing")}

                style={{
                  background: "#fff",

                  color: "#764ba2",

                  border: "none",

                  borderRadius: 8,

                  padding: "9px 20px",

                  fontWeight: 700,

                  fontSize: 14,

                  cursor: "pointer",

                  whiteSpace: "nowrap",

                  flexShrink: 0,
                }}
              >
                Upgrade now
              </button>
            </div>
          )}

          {/* Data collection toggle */}

          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <BlockStack gap="100">
                  <InlineStack gap="200" blockAlign="center">
                    <Text as="h2" variant="headingMd">
                      Data collection
                    </Text>

                    {!hasAnalyticsAccess && (
                      <Badge tone="info" icon={LockIcon}>
                        Advanced plan
                      </Badge>
                    )}
                  </InlineStack>

                  <Text as="p" variant="bodySm" tone="subdued">
                    Enable to start recording data from your store&rsquo;s new
                    orders.
                  </Text>
                </BlockStack>

                <Tooltip
                  active={!hasAnalyticsAccess ? undefined : false}

                  content="Available on the Advanced plan"
                >
                  <div
                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                  >
                    <Checkbox
                      label="Collect order data"

                      labelHidden

                      checked={collectChecked}

                      disabled={!hasAnalyticsAccess}

                      onChange={(value) => setCollectChecked(value)}
                    />

                    <Text
                      as="span"

                      variant="bodySm"

                      tone={collectChecked ? "success" : "subdued"}
                    >
                      {collectChecked ? "Enabled" : "Disabled"}
                    </Text>
                  </div>
                </Tooltip>
              </InlineStack>

              <Divider />

              <Text as="p" variant="bodySm" tone="subdued">
                While this is on, we record every new order in your store, not
                only bundle orders, so we can work out your bundle order rate.
                We save the order number, dates, totals, discounts, tax,
                shipping, payment and fulfillment status, and the products
                ordered. We do not save customer names, emails or addresses.
                Data is used solely to power your reports in this app and is
                never shared with third parties.
              </Text>
            </BlockStack>
          </Card>

          {/* Stat cards */}

          <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="400">
            {STAT_CARDS.map((card) => {
              const rawValue = statValues[card.key];

              const displayValue = card.format(rawValue, storeCurrency);

              const changeValue = statChangeValues[card.key];

              const isPositive = changeValue >= 0;

              const progress = Math.max(
                4,
                Math.min(100, Math.round(Math.abs(changeValue))),
              );

              return (
                <div
                  key={card.key}

                  style={{
                    background: "#fff",

                    border: "1px solid #e5e7eb",

                    borderRadius: 12,

                    padding: "20px",

                    position: "relative",

                    overflow: "hidden",
                  }}
                >
                  {/* Colored top accent bar */}

                  <div
                    style={{
                      position: "absolute",

                      top: 0,

                      left: 0,

                      right: 0,

                      height: 3,

                      background: card.color,

                      borderRadius: "12px 12px 0 0",
                    }}
                  />

                  <div
                    style={{
                      display: "flex",

                      alignItems: "flex-start",

                      justifyContent: "space-between",

                      marginBottom: 14,
                    }}
                  >
                    <div
                      style={{
                        width: 38,

                        height: 38,

                        borderRadius: 9,

                        background: card.bg,

                        display: "flex",

                        alignItems: "center",

                        justifyContent: "center",
                      }}
                    >
                      <span style={{ color: card.color }}>
                        <Icon source={card.icon} />
                      </span>
                    </div>
                  </div>

                  <p
                    style={{
                      margin: "0 0 4px",

                      fontSize: 13,

                      color: "#6b7280",

                      fontWeight: 500,
                    }}
                  >
                    {card.label}
                  </p>

                  <InlineStack gap="600" blockAlign="center">
                    <Text as="p" variant="headingLg">
                      {displayValue}
                    </Text>

                    <Text
                      as="span"

                      variant="bodySm"

                      tone={isPositive ? "success" : "critical"}
                    >
                      {isPositive ? "↑" : "↓"}
                      {Math.abs(changeValue).toFixed(1)}%
                    </Text>
                  </InlineStack>

                  <div
                    style={{
                      marginTop: "10px",

                      width: "155px",

                      height: "5px",

                      background: "#E5E7EB",

                      borderRadius: "10px",

                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${progress}%`,

                        height: "100%",

                        background: card.color,

                        borderRadius: "10px",
                      }}
                    />
                  </div>

                  <p
                    style={{
                      margin: "20px 0 0 0",
                      fontSize: 12,
                      color: "#9ca3af",
                    }}
                  >
                    {card.sub}
                  </p>
                </div>
              );
            })}
          </InlineGrid>

          {/* Activity chart */}

          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <BlockStack gap="0">
                  <Text as="h2" variant="headingMd">
                    Order activity
                  </Text>

                  <Text as="p" variant="bodySm" tone="subdued">
                    Bundle discount orders over time
                  </Text>
                </BlockStack>

                <Box minWidth="160px">
                  <Select
                    label="Period"

                    labelHidden

                    options={PERIOD_OPTIONS}

                    value={period}

                    onChange={handlePeriodChange}
                  />
                </Box>
              </InlineStack>

              {!showActivity ? (
                <div
                  style={{
                    height: 160,

                    display: "flex",

                    alignItems: "center",

                    justifyContent: "center",

                    background: "#f9fafb",

                    borderRadius: 8,

                    border: "1px dashed #e5e7eb",
                  }}
                >
                  <BlockStack gap="100" inlineAlign="center">
                    <Icon source={ChartHistogramFullIcon} tone="subdued" />

                    <Text as="p" tone="subdued" alignment="center">
                      {hasAnalyticsAccess
                        ? "Enable data collection above to start tracking activity."
                        : "Upgrade to the Advanced plan to see activity charts."}
                    </Text>
                  </BlockStack>
                </div>
              ) : visibleActivity.length === 0 ? (
                <div
                  style={{
                    height: 160,

                    display: "flex",

                    alignItems: "center",

                    justifyContent: "center",

                    background: "#f9fafb",

                    borderRadius: 8,

                    border: "1px dashed #e5e7eb",
                  }}
                >
                  <Text as="p" tone="subdued" alignment="center">
                    No activity recorded yet for this period.
                  </Text>
                </div>
              ) : (
               

                <div
                  className="nr-chart-wrap"
                  style={{ position: "relative", width: "100%", height: 220 }}
                >
                  <svg
                    viewBox="0 0 1000 220"

                    width="100%"

                    height="220"

                    preserveAspectRatio="none"

                    style={{ display: "block" }}
                  >
                    <defs>
                      <linearGradient
                        id="orderActivityGradient"

                        x1="0"

                        y1="0"

                        x2="0"

                        y2="1"
                      >
                        <stop
                          offset="0%"

                          stopColor="#7c3aed"

                          stopOpacity="0.25"
                        />

                        <stop
                          offset="100%"

                          stopColor="#7c3aed"

                          stopOpacity="0.02"
                        />
                      </linearGradient>
                    </defs>

                    {(() => {
                      const width = 1000;

                      const height = 220;

                      const left = 45;

                      const right = 10;

                      const top = 10;

                      const bottom = 35;

                      const chartWidth = width - left - right;

                      const chartHeight = height - top - bottom;

                      const maxCount = Math.max(
                        ...visibleActivity.map((item) => item.count),

                        1,
                      );

                      const chartMax = Math.ceil(maxCount * 1.15);

                      const getX = (index: number) =>
                        left +
                        (index / Math.max(visibleActivity.length - 1, 1)) *
                          chartWidth;

                      const getY = (count: number) =>
                        top + chartHeight - (count / chartMax) * chartHeight;

                      const points = visibleActivity.map((item, index) => ({
                        ...item,

                        x: getX(index),

                        y: getY(item.count),
                      }));

                      const linePath = points

                        .map((point, index) => {
                          if (index === 0) {
                            return `M ${point.x} ${point.y}`;
                          }

                          const previous = points[index - 1];

                          const controlX =
                            previous.x + (point.x - previous.x) / 2;

                          return `



              C ${controlX} ${previous.y},



                ${controlX} ${point.y},



                ${point.x} ${point.y}



            `;
                        })

                        .join(" ");

                      const areaPath = `



          ${linePath}



          L ${points[points.length - 1].x} ${top + chartHeight}



          L ${points[0].x} ${top + chartHeight}



          Z



        `;

                      return (
                        <>
                          {/* Grid lines */}

                          {[0, 25, 50, 75, 100].map((percentage) => {
                            const y =
                              top +
                              chartHeight -
                              (percentage / 100) * chartHeight;

                            const value = Math.round(
                              (chartMax * percentage) / 100,
                            );

                            return (
                              <g key={percentage}>
                                <line
                                  x1={left}

                                  x2={width - right}

                                  y1={y}

                                  y2={y}

                                  stroke="#e5e7eb"

                                  strokeDasharray="4 4"
                                />

                                <text
                                  x={left - 10}

                                  y={y + 4}

                                  textAnchor="end"

                                  fontSize="11"

                                  fill="#6b7280"
                                >
                                  {value}
                                </text>
                              </g>
                            );
                          })}

                          {/* Gradient area */}

                          <path
                            d={areaPath}
                            fill="url(#orderActivityGradient)"
                          />

                          {/* Smooth line */}

                          <path
                            d={linePath}

                            fill="none"

                            stroke="#6d28d9"

                            strokeWidth="3"

                            strokeLinecap="round"

                            strokeLinejoin="round"
                          />

                          {/* Hover points */}

                          {points.map((point, index) => {
                            const isHovered = hoveredBar === index;

                            return (
                              <g key={point.label}>
                                <rect
                                  x={point.x - 20}

                                  y={top}

                                  width="40"

                                  height={chartHeight}

                                  fill="transparent"

                                  style={{ cursor: "pointer" }}

                                  onMouseEnter={() => setHoveredBar(index)}

                                  onMouseLeave={() => setHoveredBar(null)}
                                />

                                {isHovered && (
                                  <>
                                    <line
                                      x1={point.x}

                                      x2={point.x}

                                      y1={top}

                                      y2={top + chartHeight}

                                      stroke="#c4b5fd"

                                      strokeDasharray="4 4"
                                    />

                                    <circle
                                      cx={point.x}

                                      cy={point.y}

                                      r="6"

                                      fill="#fff"

                                      stroke="#6d28d9"

                                      strokeWidth="3"
                                    />
                                  </>
                                )}
                              </g>
                            );
                          })}

                          {/* X-axis labels */}

                          {points.map((point, index) => (
                            <text
                              key={`label-${index}`}

                              x={point.x}

                              y={height - 10}

                              textAnchor="middle"

                              fontSize="10"

                              fill="#6b7280"
                            >
                              {visibleActivity.length <= 14 || index % 3 === 0
                                ? point.label
                                : ""}
                            </text>
                          ))}
                        </>
                      );
                    })()}
                  </svg>

                  {/* Tooltip */}

                  {hoveredBar !== null && visibleActivity[hoveredBar] && (
                    <div
                      style={{
                        position: "absolute",

                        left: `${
                          (hoveredBar /
                            Math.max(visibleActivity.length - 1, 1)) *
                          100
                        }%`,

                        top: 10,

                        transform: "translateX(-50%)",

                        background: "#1f2937",

                        color: "#fff",

                        borderRadius: 6,

                        padding: "6px 10px",

                        fontSize: 12,

                        fontWeight: 600,

                        whiteSpace: "nowrap",

                        zIndex: 10,

                        pointerEvents: "none",
                      }}
                    >
                      {visibleActivity[hoveredBar].count} order
                      {visibleActivity[hoveredBar].count !== 1 ? "s" : ""}
                      <div
                        style={{
                          fontWeight: 400,

                          opacity: 0.8,

                          marginTop: 2,
                        }}
                      >
                        {formatCurrency(
                          visibleActivity[hoveredBar].revenue,

                          storeCurrency,
                        )}
                      </div>
                    </div>
                  )}
                </div>

                //CODE TO SHOW THE DYNAMIC CHART END=======
              )}

              {/* Order Summary */}

              <div
                style={{
                  display: "grid",

                  gridTemplateColumns: "repeat(4, 1fr)",

                  border: "1px solid #e1e3e5",

                  borderRadius: "8px",

                  marginTop: "10px",

                  overflow: "hidden",

                  background: "#fff",
                }}
              >
                {/* Total Orders */}

                <div
                  style={{
                    padding: "12px 16px",

                    display: "flex",

                    alignItems: "center",

                    gap: "10px",

                    borderRight: "1px solid #e1e3e5",
                  }}
                >
                  <div
                    style={{
                      width: "36px",

                      height: "36px",

                      borderRadius: "8px",

                      background: "#f0e7ff",

                      display: "flex",

                      alignItems: "center",

                      justifyContent: "center",

                      fontSize: "18px",
                    }}
                  >
                    📊
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: "14px",
                        color: "#637381",
                        marginBottom: "3px",
                      }}
                    >
                      Total Orders
                    </div>
                    <div
                      style={{
                        fontSize: "15px",
                        fontWeight: 600,
                        color: "#202223",
                      }}
                    >
                      {orderSummary.totalOrders}
                    </div>
                  </div>
                </div>

                {/* Bundle Orders */}

                <div
                  style={{
                    padding: "12px 16px",

                    display: "flex",

                    alignItems: "center",

                    gap: "10px",

                    borderRight: "1px solid #e1e3e5",
                  }}
                >
                  <div
                    style={{
                      width: "36px",

                      height: "36px",

                      borderRadius: "8px",

                      background: "#e3f7e8",

                      display: "flex",

                      alignItems: "center",

                      justifyContent: "center",

                      fontSize: "18px",
                    }}
                  >
                    🛍️
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: "12px",

                        color: "#637381",

                        marginBottom: "3px",
                      }}
                    >
                      Bundle Orders
                    </div>

                    <div
                      style={{
                        fontSize: "15px",

                        fontWeight: 600,

                        color: "#202223",
                      }}
                    >
                      {orderSummary.bundleOrdersCount}{" "}
                      <span
                        style={{
                          fontSize: "11px",

                          fontWeight: 400,

                          color: "#637381",
                        }}
                      >
                        (
                        {orderSummary.totalOrders
                          ? (
                              (orderSummary.bundleOrdersCount /
                                orderSummary.totalOrders) *
                              100
                            ).toFixed(1)
                          : "0.0"}
                        %)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Discount Orders */}

                <div
                  style={{
                    padding: "12px 16px",

                    display: "flex",

                    alignItems: "center",

                    gap: "10px",

                    borderRight: "1px solid #e1e3e5",
                  }}
                >
                  <div
                    style={{
                      width: "36px",

                      height: "36px",

                      borderRadius: "8px",

                      background: "#fff1df",

                      display: "flex",

                      alignItems: "center",

                      justifyContent: "center",

                      fontSize: "18px",
                    }}
                  >
                    🏷️
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: "12px",

                        color: "#637381",

                        marginBottom: "3px",
                      }}
                    >
                      Discount Orders
                    </div>

                    <div
                      style={{
                        fontSize: "15px",

                        fontWeight: 600,

                        color: "#202223",
                      }}
                    >
                      {orderSummary.discountOrdersCount}{" "}
                      <span
                        style={{
                          fontSize: "11px",

                          fontWeight: 400,

                          color: "#637381",
                        }}
                      >
                        (
                        {orderSummary.totalOrders
                          ? (
                              (orderSummary.discountOrdersCount /
                                orderSummary.totalOrders) *
                              100
                            ).toFixed(1)
                          : "0.0"}
                        %)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Average Orders */}

                <div
                  style={{
                    padding: "12px 16px",

                    display: "flex",

                    alignItems: "center",

                    gap: "10px",
                  }}
                >
                  <div
                    style={{
                      width: "36px",

                      height: "36px",

                      borderRadius: "8px",

                      background: "#e8f2ff",

                      display: "flex",

                      alignItems: "center",

                      justifyContent: "center",

                      fontSize: "18px",
                    }}
                  >
                    ≈
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: "12px",

                        color: "#637381",

                        marginBottom: "3px",
                      }}
                    >
                      Avg. Orders / Day
                    </div>

                    <div
                      style={{
                        fontSize: "15px",

                        fontWeight: 600,

                        color: "#202223",
                      }}
                    >
                      {orderSummary.avgOrdersPerDay.toFixed(1)}
                    </div>
                  </div>
                </div>
              </div>
            </BlockStack>
          </Card>
        </BlockStack>
      </div>
    </Page>
  );
}
