import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import "app/app.global.css";
import { AreaChart, Area, ResponsiveContainer, Tooltip } from "recharts";
import { RecommendedApps } from "../components/RecommendedApps";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Text,
  Card,
  BlockStack,
  Box,
  InlineStack,
  Badge,
  Banner,
  Button,
  InlineGrid,
  Icon,
  Divider,
} from "@shopify/polaris";
import {
  PackageIcon,
  ChartVerticalIcon,
  PlusIcon,
  ClockIcon,
  ChevronRightIcon,
  PauseCircleIcon,
  ArrowDiagonalIcon,
  ConnectIcon,
  ChartLineIcon,
  SettingsIcon,
  SaveIcon,
  PlayIcon,
} from "@shopify/polaris-icons";

import { authenticate } from "../shopify.server";
import { BundlePlanBadge } from "../components/BundlePlanBadge";
import { getBundlePlans } from "../utils/bundlePlan.server";
import db from "../db.server";
import { bundleSummary, bundleSummaryCount } from "../utils/bundleSummary";
import { formatMoney } from "../utils/currency";
import { getShopCurrency } from "../utils/shopCurrency.server";
import { getShopPlanFromDB } from "../utils/planUtils";
import { getBundleEditPath, getBundleLogoByType } from "../utils/bundleRoutes";

function toNumber(value: unknown): number {
  return value == null ? 0 : Number(value);
}

function percentChange(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return ((current - previous) / previous) * 100;
}

// Cumulative count of items (by createdAt) at the end of each of the last
// `weeks` weeks — a genuine growth trend, not fabricated data.
function cumulativeWeeklyTrend(items: { createdAt: Date }[], weeks = 12) {
  const msWeek = 7 * 24 * 60 * 60 * 1000;
  const end = Date.now();
  const start = end - weeks * msWeek;
  const points: { value: number }[] = [];
  for (let i = 1; i <= weeks; i++) {
    const weekEnd = start + i * msWeek;
    points.push({
      value: items.filter((it) => it.createdAt.getTime() <= weekEnd).length,
    });
  }
  return points;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const shopCurrency = await getShopCurrency(admin, shop);
  const plan = await getShopPlanFromDB(shop);

  // Proceed with loading the normal data for the dashboard
  const totalBundles = await db.bundle.count({ where: { shop } });
  const activeBundles = await db.bundle.count({
    where: { shop, status: "ACTIVE" },
  });
  const pausedBundles = await db.bundle.count({
    where: { shop, status: { not: "ACTIVE" } },
  });

  const recentBundles = await db.bundle.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
    take: 5,
    include: { quantityBreaks: true, _count: bundleSummaryCount },
  });

  // Sparkline trends: real weekly cumulative bundle counts, filtered by
  // current status for Active/Paused (see [[analytics dashboard rebuild]]).
  const bundlesForTrend = await db.bundle.findMany({
    where: { shop },
    select: { createdAt: true, status: true },
  });
  const totalTrend = cumulativeWeeklyTrend(bundlesForTrend);
  const activeTrend = cumulativeWeeklyTrend(
    bundlesForTrend.filter((b) => b.status === "ACTIVE"),
  );
  const pausedTrend = cumulativeWeeklyTrend(
    bundlesForTrend.filter((b) => b.status !== "ACTIVE"),
  );

  // Bundle Performance + Top Performing Bundle, scoped to the current
  // calendar month (vs. the prior calendar month for % change).
  const now = new Date();
  const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const excludeTestOrders = process.env.NODE_ENV === "production";

  const monthOrders = await db.shopifyOrder.findMany({
    where: {
      shopDomain: shop,
      // Only sum orders placed in the shop's current currency so a past
      // currency switch doesn't mix e.g. USD and INR amounts together.
      currency: shopCurrency.currencyCode,
      ...(excludeTestOrders ? { isTest: false } : {}),
      shopifyCreatedAt: { gte: startOfPrevMonth, lte: now },
    },
    select: {
      id: true,
      totalPrice: true,
      shopifyCreatedAt: true,
      bundleOrders: {
        select: { bundleId: true, bundleRevenue: true, bundleDiscount: true },
      },
    },
    orderBy: { shopifyCreatedAt: "asc" },
  });

  const thisMonthOrders = monthOrders.filter(
    (o) => o.shopifyCreatedAt >= startOfThisMonth,
  );
  const prevMonthOrders = monthOrders.filter(
    (o) => o.shopifyCreatedAt < startOfThisMonth,
  );

  function computeMonthStats(orders: typeof monthOrders) {
    const bundleOrders = orders.filter((o) => o.bundleOrders.length > 0);
    const revenue = bundleOrders.reduce(
      (sum, o) => sum + toNumber(o.totalPrice),
      0,
    );
    const conversionRate = orders.length
      ? (bundleOrders.length / orders.length) * 100
      : 0;
    return { orderCount: bundleOrders.length, revenue, conversionRate };
  }

  const thisMonthStats = computeMonthStats(thisMonthOrders);
  const prevMonthStats = computeMonthStats(prevMonthOrders);

  const performance = {
    orders: thisMonthStats.orderCount,
    ordersChange: percentChange(
      thisMonthStats.orderCount,
      prevMonthStats.orderCount,
    ),
    revenue: thisMonthStats.revenue,
    revenueChange: percentChange(
      thisMonthStats.revenue,
      prevMonthStats.revenue,
    ),
    conversionRate: thisMonthStats.conversionRate,
    conversionRateChange: percentChange(
      thisMonthStats.conversionRate,
      prevMonthStats.conversionRate,
    ),
  };

  // Cumulative revenue-so-far-this-month, one point per elapsed day.
  const daysSoFar = now.getDate();
  const dailyRevenue = new Array(daysSoFar).fill(0);
  for (const order of thisMonthOrders) {
    if (order.bundleOrders.length === 0) continue;
    const dayIndex = order.shopifyCreatedAt.getDate() - 1;
    if (dayIndex >= 0 && dayIndex < daysSoFar) {
      dailyRevenue[dayIndex] += toNumber(order.totalPrice);
    }
  }
  let cumulative = 0;
  const performanceChartData = dailyRevenue.map((v) => {
    cumulative += v;
    return { value: Math.round(cumulative * 100) / 100 };
  });

  // Top performing bundle this month, ranked by revenue after bundle discounts.
  const bundleTotals = new Map<
    string,
    { revenue: number; orderIds: Set<string> }
  >();
  for (const order of thisMonthOrders) {
    for (const bo of order.bundleOrders) {
      const entry = bundleTotals.get(bo.bundleId) ?? {
        revenue: 0,
        orderIds: new Set<string>(),
      };
      entry.revenue += toNumber(bo.bundleRevenue) - toNumber(bo.bundleDiscount);
      entry.orderIds.add(order.id);
      bundleTotals.set(bo.bundleId, entry);
    }
  }
  let topBundleId: string | null = null;
  let topBundleRevenue = 0;
  let topBundleOrderCount = 0;
  for (const [bundleId, entry] of bundleTotals) {
    if (entry.revenue > topBundleRevenue) {
      topBundleId = bundleId;
      topBundleRevenue = entry.revenue;
      topBundleOrderCount = entry.orderIds.size;
    }
  }
  const topBundleRecord = topBundleId
    ? await db.bundle.findUnique({
        where: { id: topBundleId },
        select: { id: true, name: true, title: true, bundleType: true },
      })
    : null;
  const topBundle = topBundleRecord
    ? {
        name: topBundleRecord.name,
        title: topBundleRecord.title,
        bundleType: topBundleRecord.bundleType,
        orders: topBundleOrderCount,
        revenue: topBundleRevenue,
      }
    : null;

  return json({
    totalBundles,
    activeBundles,
    pausedBundles,
    recentBundles,
    totalTrend,
    activeTrend,
    pausedTrend,
    performance,
    performanceChartData,
    topBundle,
    shopCurrency,
    // Advanced is the highest plan, so there is nothing to upgrade to.
    canUpgrade: plan.key !== "advanced",
    bundlePlans: await getBundlePlans(admin, shop, recentBundles),
  });
};

// Custom sparkline end-dot: only the most recent point gets a filled,
// surface-ringed marker in the accent color (dataviz stat-tile trend spec).
function makeSparklineDot(color: string, length: number) {
  return (props: any) => {
    const { cx, cy, index } = props;
    if (index !== length - 1)
      return (
        <g
          key={`dot-${index}`}
          {...({ className: "dashboard-node-001" } as any)}
        />
      );
    return (
      <circle
        key={`dot-${index}`}
        cx={cx}
        cy={cy}
        r={4}
        fill={color}
        stroke="#fff"
        strokeWidth={2}
        {...({ className: "dashboard-node-002" } as any)}
      />
    );
  };
}

export default function Index() {
  const data = useLoaderData<typeof loader>();
  const {
    totalBundles,
    activeBundles,
    pausedBundles,
    recentBundles,
    totalTrend,
    activeTrend,
    pausedTrend,
    performance,
    performanceChartData,
    topBundle,
    shopCurrency,
    canUpgrade,
    bundlePlans,
  } = data;
  const navigate = useNavigate();
  const formatCurrency = (value: number) => formatMoney(value, shopCurrency);

  const bundleTypeImages = {
    "Volume discount": "/bundle-logo/Volume-discount.png",
    "Quantity breaks": "/bundle-logo/Quantity-break.png",
    "Classic bundle": "/bundle-logo/Classic-bundle.png",
    "Standalone product bundle": "/bundle-logo/Standalone-bundle.png",
  };

  return (
    <Page {...({ className: "dashboard-node-003" } as any)}>
      <div className="nr-dashboard dashboard-node-004">
        {/* Raw HTML: as a text child, the server escapes > and " and breaks these rules until hydration (page blink). */}
        <style className="dashboard-node-005" dangerouslySetInnerHTML={{ __html: `
        /* Screenshot-match dashboard skin. Existing logic/JSX is untouched. */
        .nr-dashboard{
          --nr-purple:#6d3df5;--nr-purple-2:#8b55ff;--nr-green:#14c875;--nr-orange:#ffad0a;
          --nr-ink:#11172b;--nr-muted:#667085;--nr-border:#e4e9f2;--nr-bg:#f7f9ff;
          width:100%;position:relative;padding:4px 0 30px;color:var(--nr-ink);isolation:isolate;
        }
          span.Polaris-Icon.Polaris-Icon--toneMagic {
    width: 30px !IMPORTANT;
    height: 30px !important;
}
.dashboard-node-017 {
    background-color: #e9e5ff !important;
    height: 45px;
    width: 45px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    margin-bottom: 15px;
}
.dashboard-node-030 {
    background-color: #b4fed2!important;
    height: 45px;
    width: 45px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    margin-bottom: 15px;
}
.dashboard-node-045 {
    background-color: #ffeb78 !important;
    height: 45px;
    width: 45px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    margin-bottom: 15px;
}
h1.Polaris-Text--root.Polaris-Text--headingLg {
    padding-bottom: 10px;
}
        body{background:#f7f9ff!important;}
        .Polaris-Page{max-width:1200px!important;padding-left:24px!important;padding-right:24px!important;}
        .Polaris-Page::before,.Polaris-Page::after{content:"";position:fixed;z-index:-2;border-radius:50%;pointer-events:none;filter:blur(.2px)}
        .Polaris-Page::before{width:520px;height:520px;left:-300px;bottom:-250px;background:radial-gradient(circle,rgba(117,82,255,.16),rgba(117,82,255,.04) 48%,transparent 69%)}
        .Polaris-Page::after{width:430px;height:430px;right:-245px;top:170px;background:radial-gradient(circle,rgba(123,85,255,.12),rgba(123,85,255,.03) 52%,transparent 70%)}
        .nr-dashboard::before{content:"";position:fixed;inset:0;z-index:-3;pointer-events:none;background:radial-gradient(circle at 49% 2%,rgba(151,126,255,.08),transparent 28%),radial-gradient(circle at 96% 8%,rgba(137,101,255,.09),transparent 12%),linear-gradient(180deg,#f8faff 0%,#f6f8ff 100%)}
        .nr-dashboard::after{content:"";position:fixed;width:115px;height:115px;right:46px;top:48px;border-radius:50%;z-index:-1;pointer-events:none;background:radial-gradient(circle,rgba(143,101,255,.14),rgba(143,101,255,.02) 62%,transparent 70%)}
        .nr-dashboard h1{font-size:29px!important;line-height:1.12!important;letter-spacing:-.035em!important;font-weight:750!important;color:#0d1225!important;margin:0!important}
        .nr-dashboard h1::before{content:"▦";display:inline-grid;place-items:center;width:52px;height:52px;margin-right:15px;vertical-align:middle;border:1px solid #ddd7ff;border-radius:13px;color:#7048f6;font-size:24px;font-weight:500;background:linear-gradient(145deg,#fff,#eee9ff);box-shadow:0 6px 16px rgba(96,66,210,.12)}
        .nr-dashboard .Polaris-Text--subdued{color:#68738c!important}
        .nr-dashboard>.Polaris-BlockStack{gap:20px!important}

        .nr-dashboard .Polaris-Card{border:1px solid rgba(220,226,238,.92)!important;border-radius:15px!important;background:rgba(255,255,255,.88)!important;box-shadow:0 7px 24px rgba(43,56,94,.055)!important;overflow:hidden;transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease;backdrop-filter:blur(12px)}
        .nr-dashboard .Polaris-Card:hover{transform:translateY(-1px);box-shadow:0 10px 30px rgba(43,56,94,.085)!important;border-color:#d8def0!important}

        /* Top KPI cards */
        .nr-stats-grid>.Polaris-InlineGrid{gap:22px!important}
        .nr-stats-grid .Polaris-Card{min-height:150px!important;position:relative;padding:18px 20px!important}
        .nr-stats-grid .Polaris-Card::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 82% 0,rgba(116,76,246,.08),transparent 35%)}
        .nr-stats-grid .Polaris-InlineGrid>:nth-child(2) .Polaris-Card::before{background:radial-gradient(circle at 82% 0,rgba(20,200,117,.09),transparent 35%)}
        .nr-stats-grid .Polaris-InlineGrid>:nth-child(3) .Polaris-Card::before{background:radial-gradient(circle at 82% 0,rgba(255,173,10,.10),transparent 35%)}
        .nr-stats-grid .Polaris-Card .Polaris-Box[style*="40px"]{width:48px!important;min-width:48px!important;max-width:48px!important;height:48px!important;display:grid!important;place-items:center!important;border-radius:12px!important;box-shadow:0 5px 12px rgba(83,54,190,.12)}
        .nr-stats-grid .Polaris-InlineGrid>:nth-child(1) .Polaris-Card .Polaris-Box[style*="40px"]{background:linear-gradient(145deg,#eee9ff,#dcd2ff)!important;color:#7048f6!important}
        .nr-stats-grid .Polaris-InlineGrid>:nth-child(2) .Polaris-Card .Polaris-Box[style*="40px"]{background:linear-gradient(145deg,#e5fff1,#c8f6dd)!important;color:#10b968!important}
        .nr-stats-grid .Polaris-InlineGrid>:nth-child(3) .Polaris-Card .Polaris-Box[style*="40px"]{background:linear-gradient(145deg,#fff8df,#ffedb5)!important;color:#f3a300!important}
        .nr-stats-grid .Polaris-Text--heading2xl{font-size:30px!important;line-height:1!important;color:#17213a!important;font-weight:500!important}
        .nr-stats-grid h3{color:#11172b!important;font-weight:700!important}
        .nr-stats-grid .recharts-responsive-container{margin-bottom:-6px}

        /* Recent bundles */
        .nr-recent-card,.nr-recent-card+.x{position:relative}
        .nr-dashboard>.Polaris-BlockStack>.Polaris-Card{padding:18px 20px!important}
        .nr-dashboard>.Polaris-BlockStack>.Polaris-Card .Polaris-BlockStack{gap:12px!important}
        .nr-primary-action .Polaris-Button{min-height:41px!important;padding:0 20px!important;border:0!important;border-radius:11px!important;background:linear-gradient(135deg,#7b49f7,#5b2ee7)!important;color:#fff!important;font-weight:650!important;box-shadow:0 7px 16px rgba(100,52,232,.25)!important}
        .nr-primary-action .Polaris-Button svg{fill:#fff!important}
        .nr-dashboard>.Polaris-BlockStack>.Polaris-Card .Polaris-Box[style*="border"]{background:#fff!important;border-color:#dfe5ef!important;border-radius:12px!important;padding:10px 14px!important}
        .nr-dashboard>.Polaris-BlockStack>.Polaris-Card img{border-radius:11px!important}
        .nr-edit-action .Polaris-Button{color:#356ff4!important;font-weight:650!important}
        .nr-dashboard .Polaris-Badge{border-radius:999px!important;padding:4px 12px!important;font-weight:650!important}
           .dashboard-node-007 {
    padding-bottom: 20px;
}
h1.Polaris-Text--root.Polaris-Text--.Polaris-Page {
    padding-bottom: 20px;
}
.Polaris-InlineGrid {
    padding-bottom: 20px;
}
.dashboard-node-083 {
    padding-top: 20px;
}
.dashboard-node-176 .Polaris-Box {
    padding: 25px 15px !important;
    background: radial-gradient(circle at 70% 120%, rgba(178, 119, 255, 0.65) 0%, transparent 38%),  linear-gradient(110deg, #6742F4 0%, #753CF4 35%, #9145F7 68%, #A967F8 100%) !important;
}

    .dashboard-node-100 {
    padding: 15px 0px;
}
h2.Polaris-Text--root.Polaris-Text--headingSm.Polaris-Text--bold {
    font-size: 16px;
    color: #fff;
    padding-bottom: 10px !important;
}
        /* Lower 3-column area */
        .nr-dashboard>.Polaris-Box[style*="padding-block-start"]{padding-top:0!important}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid{gap:16px!important;align-items:stretch!important}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card{height:100%;min-height:308px;padding:18px!important}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:first-child{background:linear-gradient(145deg,#fff 0%,#fff 62%,#f8f5ff 100%)!important}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:nth-child(2){background:radial-gradient(circle at 50% 45%,rgba(127,76,245,.07),transparent 25%),#fff!important}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:nth-child(3){background:#fff!important}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:nth-child(3) .Polaris-BlockStack>.Polaris-BlockStack>div{border:1px solid #e1e6ef;border-radius:11px;padding:8px 10px!important;margin:0!important;transition:.16s ease}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:nth-child(3) .Polaris-BlockStack>.Polaris-BlockStack>div:hover{background:#faf9ff;transform:translateX(2px)}
        .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:nth-child(3) .Polaris-Divider{display:none}
        .nr-analytics-action .Polaris-Button{min-height:40px!important;border:1px solid #cfc3ff!important;border-radius:10px!important;background:#fff!important;color:#5e35e4!important;font-weight:650!important;box-shadow:0 3px 8px rgba(97,55,216,.08)!important}

        /* Upgrade bar */
        .nr-upgrade-card .Polaris-Card{min-height:84px!important;border:0!important;border-radius:14px!important;background:radial-gradient(circle at 77% 110%,rgba(255,255,255,.16),transparent 28%),linear-gradient(105deg,#7041f4 0%,#843ff4 55%,#a467f7 100%)!important;box-shadow:0 12px 26px rgba(99,57,218,.18)!important;color:#fff!important;position:relative;overflow:hidden}
        .nr-upgrade-card .Polaris-Card::before{content:"";position:absolute;left:38%;bottom:-105px;width:430px;height:170px;border:1px solid rgba(255,255,255,.15);border-radius:50%;transform:rotate(8deg)}
        .nr-upgrade-card .Polaris-Text,.nr-upgrade-card .Polaris-Text--subdued{color:#fff!important}
        .nr-upgrade-card button{background:#fff!important;color:#5d34df!important;border:0!important;border-radius:11px!important;padding:11px 22px!important;font-weight:700!important;box-shadow:0 5px 14px rgba(44,23,112,.14)!important}
        .nr-upgrade-card button svg{fill:#5d34df!important;color:#5d34df!important}

        .recharts-responsive-container:focus-visible{outline:none!important}
        .nr-dashboard svg{transition:transform .18s ease}
        .nr-dashboard button:hover svg{transform:translateX(1px)}

        @media(min-width:1200px){
          .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid{grid-template-columns:1.18fr 1.1fr 1.05fr!important}
        }
        @media(max-width:1100px){
          .nr-stats-grid>.Polaris-InlineGrid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
          .nr-stats-grid>.Polaris-InlineGrid>:first-child{grid-column:1/-1}
          .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
          .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>:first-child{grid-column:1/-1}
        }
        @media(max-width:760px){
          .Polaris-Page{padding-left:14px!important;padding-right:14px!important}
          .nr-dashboard{padding-bottom:18px}
          .nr-dashboard h1{font-size:24px!important}
          .nr-dashboard h1::before{width:43px;height:43px;font-size:20px;margin-right:10px}
          .nr-stats-grid>.Polaris-InlineGrid,.nr-dashboard>.Polaris-Box>.Polaris-InlineGrid{grid-template-columns:1fr!important;gap:14px!important}
          .nr-stats-grid>.Polaris-InlineGrid>:first-child,.nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>:first-child{grid-column:auto}
          .nr-stats-grid .Polaris-Card{min-height:142px!important}
          .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card{min-height:auto}
          .nr-upgrade-card .Polaris-InlineStack{flex-wrap:wrap!important}
          .nr-upgrade-card button{width:100%;margin-top:8px}
          .dashboard-node-083 .Polaris-InlineGrid {
    grid-template-columns: auto !important;
}
        }
        @media(max-width:520px){
          .nr-dashboard>.Polaris-BlockStack>.Polaris-Card>.Polaris-BlockStack>.Polaris-InlineStack{align-items:flex-start!important;gap:10px!important}
          .nr-primary-action{width:100%}.nr-primary-action .Polaris-Button{width:100%}
          // .nr-stats-grid .recharts-responsive-container{max-width:105px}
          .nr-dashboard>.Polaris-Box>.Polaris-InlineGrid>.Polaris-Card:first-child .Polaris-InlineStack[style]{flex-wrap:wrap!important}
          button.dashboard-node-190 {
    max-width: 160px;
}
        }
      ` }} />

        <BlockStack gap="600" {...({ className: "dashboard-node-006" } as any)}>
          <BlockStack
            gap="100"
            {...({ className: "dashboard-node-007" } as any)}
          >
            <Text
              as="h1"
              variant="headingLg"
              {...({ className: "dashboard-node-008" } as any)}
            >
              Dashboard
            </Text>

            <Text
              as="p"
              tone="subdued"
              {...({ className: "dashboard-node-009" } as any)}
            >
              Overview of your bundle performance and management
            </Text>
          </BlockStack>

          {/* Welcome Banner */}

          {totalBundles === 0 && (
            <Banner
              title="Get started with Bundler"

              tone="info"

              action={{
                content: "Create bundle",

                onAction: () => navigate("/app/bundles/new"),
              }}

              {...({ className: "dashboard-node-010" } as any)}
            >
              <p {...({ className: "dashboard-node-011" } as any)}>
                Create your first quantity breaks bundle to offer bulk discounts
                and increase your average order value.
              </p>
            </Banner>
          )}

          {/* Stats Cards */}

          <div className="nr-stats-grid dashboard-node-012">
            <InlineGrid
              columns={3}
              gap="400"
              {...({ className: "dashboard-node-013" } as any)}
            >
              <Card {...({ className: "dashboard-node-014" } as any)}>
                <InlineStack
                  align="space-between"
                  blockAlign="end"
                  wrap={false}
                  {...({ className: "dashboard-node-015" } as any)}
                >
                  {/* Left Content */}

                  <BlockStack
                    gap="300"
                    {...({ className: "dashboard-node-016" } as any)}
                  >
                    <Box
                      background="bg-fill-magic-secondary"

                      borderRadius="200"

                      padding="300"

                      minWidth="40px"

                      maxWidth="40px"

                      {...({ className: "dashboard-node-017" } as any)}
                    >
                      <Icon
                        source={PackageIcon}
                        tone="magic"
                        {...({ className: "dashboard-node-018" } as any)}
                      />
                    </Box>

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-019" } as any)}
                    >
                      <Text
                        as="h3"
                        variant="headingSm"
                        tone="subdued"
                        {...({ className: "dashboard-node-020" } as any)}
                      >
                        Total Bundles
                      </Text>

                      <Text
                        as="p"
                        variant="heading2xl"
                        {...({ className: "dashboard-node-021" } as any)}
                      >
                        {totalBundles}
                      </Text>

                      <Text
                        as="span"
                        variant="bodySm"
                        tone="subdued"
                        {...({ className: "dashboard-node-022" } as any)}
                      >
                        All time
                      </Text>
                    </BlockStack>
                  </BlockStack>

                  {/* Right Chart */}

                  <div
                    style={{
                      width: "150px",

                      height: "90px",

                      flexShrink: 0,
                    }}

                    {...({ className: "dashboard-node-023" } as any)}
                  >
                    <ResponsiveContainer
                      width="100%"
                      height="100%"
                      {...({ className: "dashboard-node-024" } as any)}
                    >
                      <AreaChart
                        data={totalTrend}

                        margin={{ top: 5, right: 4, left: 4, bottom: 0 }}

                        {...({ className: "dashboard-node-025" } as any)}
                      >
                        <Area
                          type="monotone"

                          dataKey="value"

                          stroke="#8051ff"

                          strokeWidth={2}

                          fill="#8051ff"

                          fillOpacity={0.1}

                          dot={makeSparklineDot("#8051ff", totalTrend.length)}

                          isAnimationActive={false}

                          {...({ className: "dashboard-node-026" } as any)}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </InlineStack>
              </Card>

              <Card {...({ className: "dashboard-node-027" } as any)}>
                <InlineStack
                  align="space-between"
                  blockAlign="end"
                  wrap={false}
                  {...({ className: "dashboard-node-028" } as any)}
                >
                  <BlockStack
                    gap="300"
                    {...({ className: "dashboard-node-029" } as any)}
                  >
                    <Box
                      background="bg-fill-success-secondary"

                      borderRadius="200"

                      padding="200"

                      minWidth="40px"

                      maxWidth="40px"

                      {...({ className: "dashboard-node-030" } as any)}
                    >
                      <Icon
                        source={ChartVerticalIcon}
                        tone="success"
                        {...({ className: "dashboard-node-031" } as any)}
                      />
                    </Box>

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-032" } as any)}
                    >
                      <Text
                        as="h3"
                        variant="headingSm"
                        tone="subdued"
                        {...({ className: "dashboard-node-033" } as any)}
                      >
                        Active Bundles
                      </Text>

                      <Text
                        as="p"
                        variant="heading2xl"
                        {...({ className: "dashboard-node-034" } as any)}
                      >
                        {activeBundles}
                      </Text>

                      <InlineStack
                        gap="100"
                        blockAlign="center"
                        {...({ className: "dashboard-node-035" } as any)}
                      >
                        <Text
                          as="span"
                          variant="bodySm"
                          tone="subdued"
                          {...({ className: "dashboard-node-036" } as any)}
                        >
                          Currently active
                        </Text>

                        <Badge
                          tone="success"
                          size="small"
                          {...({ className: "dashboard-node-037" } as any)}
                        >
                          {totalBundles
                            ? `↗ ${Math.round((activeBundles / totalBundles) * 100)}%`
                            : "↗ 0%"}
                        </Badge>
                      </InlineStack>
                    </BlockStack>
                  </BlockStack>

                  {/* Right Chart */}

                  <div
                    style={{
                      width: "150px",

                      height: "90px",

                      flexShrink: 0,
                    }}

                    {...({ className: "dashboard-node-038" } as any)}
                  >
                    <ResponsiveContainer
                      width="100%"
                      height="100%"
                      {...({ className: "dashboard-node-039" } as any)}
                    >
                      <AreaChart
                        data={activeTrend}

                        margin={{ top: 5, right: 4, left: 4, bottom: 0 }}

                        {...({ className: "dashboard-node-040" } as any)}
                      >
                        <Area
                          type="monotone"

                          dataKey="value"

                          stroke="#12b76a"

                          strokeWidth={2}

                          fill="#12b76a"

                          fillOpacity={0.1}

                          dot={makeSparklineDot("#12b76a", activeTrend.length)}

                          isAnimationActive={false}

                          {...({ className: "dashboard-node-041" } as any)}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </InlineStack>
              </Card>

              <Card {...({ className: "dashboard-node-042" } as any)}>
                <InlineStack
                  align="space-between"
                  blockAlign="end"
                  wrap={false}
                  {...({ className: "dashboard-node-043" } as any)}
                >
                  <BlockStack
                    gap="300"
                    {...({ className: "dashboard-node-044" } as any)}
                  >
                    <Box
                      background="bg-fill-caution-secondary"

                      borderRadius="200"

                      padding="200"

                      minWidth="40px"

                      maxWidth="40px"

                      {...({ className: "dashboard-node-045" } as any)}
                    >
                      <Icon
                        source={PauseCircleIcon}
                        tone="caution"
                        {...({ className: "dashboard-node-046" } as any)}
                      />
                    </Box>

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-047" } as any)}
                    >
                      <Text
                        as="h3"
                        variant="headingSm"
                        tone="subdued"
                        {...({ className: "dashboard-node-048" } as any)}
                      >
                        Paused Bundles
                      </Text>

                      <Text
                        as="p"
                        variant="heading2xl"
                        {...({ className: "dashboard-node-049" } as any)}
                      >
                        {pausedBundles}
                      </Text>

                      <InlineStack
                        gap="100"
                        blockAlign="center"
                        {...({ className: "dashboard-node-050" } as any)}
                      >
                        <Text
                          as="span"
                          variant="bodySm"
                          tone="subdued"
                          {...({ className: "dashboard-node-051" } as any)}
                        >
                          Currently paused
                        </Text>

                        <Badge
                          tone={pausedBundles ? "warning" : undefined}

                          size="small"

                          {...({ className: "dashboard-node-052" } as any)}
                        >
                          {totalBundles
                            ? `↘ ${Math.round((pausedBundles / totalBundles) * 100)}%`
                            : "− 0%"}
                        </Badge>
                      </InlineStack>
                    </BlockStack>
                  </BlockStack>

                  {/* Right Chart */}

                  <div
                    style={{
                      width: "150px",

                      height: "90px",

                      flexShrink: 0,
                    }}

                    {...({ className: "dashboard-node-053" } as any)}
                  >
                    <ResponsiveContainer
                      width="100%"
                      height="100%"
                      {...({ className: "dashboard-node-054" } as any)}
                    >
                      <AreaChart
                        data={pausedTrend}

                        margin={{ top: 5, right: 4, left: 4, bottom: 0 }}

                        {...({ className: "dashboard-node-055" } as any)}
                      >
                        <Area
                          type="monotone"

                          dataKey="value"

                          stroke="#eab308"

                          strokeWidth={2}

                          fill="#eab308"

                          fillOpacity={0.1}

                          dot={makeSparklineDot("#eab308", pausedTrend.length)}

                          isAnimationActive={false}

                          {...({ className: "dashboard-node-056" } as any)}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </InlineStack>
              </Card>
            </InlineGrid>
          </div>

          {/* Recent Bundles */}

          <Card {...({ className: "dashboard-node-057" } as any)}>
            <BlockStack
              gap="400"
              {...({ className: "dashboard-node-058" } as any)}
            >
              <InlineStack
                align="space-between"
                blockAlign="center"
                {...({ className: "dashboard-node-059" } as any)}
              >
                <InlineStack
                  gap="200"
                  blockAlign="center"
                  {...({ className: "dashboard-node-060" } as any)}
                >
                  <Icon
                    source={ClockIcon}
                    tone="subdued"
                    {...({ className: "dashboard-node-061" } as any)}
                  />

                  <Text
                    as="h2"
                    variant="headingMd"
                    {...({ className: "dashboard-node-062" } as any)}
                  >
                    Recent Bundles
                  </Text>
                </InlineStack>

                <div className="violet-button-wrapper nr-primary-action dashboard-node-063">
                  <Button
                    icon={PlusIcon}

                    onClick={() => navigate("/app/bundles/new")}

                    {...({ className: "dashboard-node-064" } as any)}
                  >
                    Create bundle
                  </Button>
                </div>
              </InlineStack>
              <Divider />

              {recentBundles.length === 0 ? (
                <Box
                  paddingBlockStart="400"
                  paddingBlockEnd="400"
                  {...({ className: "dashboard-node-065" } as any)}
                >
                  <BlockStack
                    gap="200"
                    inlineAlign="center"
                    {...({ className: "dashboard-node-066" } as any)}
                  >
                    <Text
                      as="p"
                      tone="subdued"
                      alignment="center"
                      {...({ className: "dashboard-node-067" } as any)}
                    >
                      No bundles yet. Create your first bundle to get started.
                    </Text>
                  </BlockStack>
                </Box>
              ) : (
                <BlockStack
                  gap="300"
                  {...({ className: "dashboard-node-068" } as any)}
                >
                  {recentBundles.map((bundle: any) => (
                    <Box
                      key={bundle.id}

                      padding="100"

                      borderWidth="025"

                      borderColor="border"

                      borderRadius="200"

                      {...({ className: "dashboard-node-069" } as any)}
                    >
                      <InlineStack
                        align="space-between"
                        blockAlign="center"
                        {...({ className: "dashboard-node-070" } as any)}
                      >
                        {/* Fixed-width name column, so the plan badges line up */}
                        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                        <div style={{ width: "min(300px, 50vw)", overflowWrap: "anywhere" }}>
                        <InlineStack
                          gap="300"
                          blockAlign="center"
                          align="start"
                          wrap={false}
                          {...({ className: "dashboard-node-071" } as any)}
                        >
                          <Box
                            {...({ className: "dashboard-node-072" } as any)}
                          >
                            <img
                              src={
                                getBundleLogoByType(bundle.bundleType) ||
                                bundleTypeImages[
                                  bundle.name as keyof typeof bundleTypeImages
                                ] ||
                                "/bundle-logo/Standalone-bundle.png"
                              }

                              alt={bundle.name}

                              style={{
                                width: "50px",

                                height: "50px",

                                objectFit: "contain",
                              }}

                              {...({ className: "dashboard-node-073" } as any)}
                            />
                          </Box>

                          <BlockStack
                            gap="100"
                            {...({ className: "dashboard-node-074" } as any)}
                          >
                            <Text
                              as="p"

                              variant="bodyMd"

                              fontWeight="semibold"

                              {...({ className: "dashboard-node-075" } as any)}
                            >
                              {bundle.name}
                            </Text>

                            <Text
                              as="span"
                              variant="bodySm"
                              tone="subdued"
                              {...({ className: "dashboard-node-076" } as any)}
                            >
                              {bundleSummary(bundle)}
                            </Text>
                          </BlockStack>
                        </InlineStack>
                        </div>
                        <BundlePlanBadge plan={bundlePlans[bundle.id]} />
                        </div>

                        <InlineStack
                          gap="300"
                          blockAlign="center"
                          {...({ className: "dashboard-node-077" } as any)}
                        >
                          <Badge
                            tone={
                              bundle.status === "ACTIVE"
                                ? "success"
                                : "warning"
                            }

                            {...({ className: "dashboard-node-078" } as any)}
                          >
                            {bundle.status === "ACTIVE" ? "ACTIVE" : "PAUSED"}
                          </Badge>

                          <InlineStack
                            gap="0"
                            blockAlign="center"
                            wrap={false}
                            {...({ className: "dashboard-node-079" } as any)}
                          >
                            <div className="dash-edit-btn nr-edit-action dashboard-node-080">
                              <Button
                                variant="plain"

                                onClick={() =>
                                  navigate(
                                    getBundleEditPath(bundle, "dashboard"),
                                  )
                                }

                                {...({
                                  className: "dashboard-node-081",
                                } as any)}
                              >
                                Edit
                              </Button>
                            </div>

                            <Icon
                              source={ChevronRightIcon}
                              tone="subdued"
                              {...({ className: "dashboard-node-082" } as any)}
                            />
                          </InlineStack>
                        </InlineStack>
                      </InlineStack>
                      <Divider />
                    </Box>
                  ))}
                </BlockStack>
              )}
            </BlockStack>
          </Card>
        </BlockStack>

        {/* Analytic seciton card */}

        <Box
          paddingBlockStart="600"
          {...({ className: "dashboard-node-083" } as any)}
        >
          <InlineGrid
            columns={3}
            gap="400"
            {...({ className: "dashboard-node-084" } as any)}
          >
            <Card {...({ className: "dashboard-node-085" } as any)}>
              <BlockStack
                gap="400"
                {...({ className: "dashboard-node-086" } as any)}
              >
                {/* Header */}

                <InlineStack
                  align="space-between"
                  blockAlign="center"
                  {...({ className: "dashboard-node-087" } as any)}
                >
                  <InlineStack
                    gap="200"
                    blockAlign="center"
                    {...({ className: "dashboard-node-088" } as any)}
                  >
                    <Box
                      background="bg-fill-magic-secondary"

                      borderRadius="200"

                      padding="150"

                      {...({ className: "dashboard-node-089" } as any)}
                    >
                      <Icon
                        source={PackageIcon}
                        tone="magic"
                        {...({ className: "dashboard-node-090" } as any)}
                      />
                    </Box>

                    <Text
                      as="h2"
                      variant="headingMd"
                      {...({ className: "dashboard-node-091" } as any)}
                    >
                      Bundle Performance
                    </Text>
                  </InlineStack>

                  <Button
                    variant="secondary"
                    {...({ className: "dashboard-node-092" } as any)}
                  >
                    This Month
                  </Button>
                </InlineStack>

                {/* Metrics + Chart */}

                <InlineStack
                  align="space-between"

                  blockAlign="center"

                  wrap={false}

                  gap="600"

                  {...({ className: "dashboard-node-093" } as any)}
                >
                  {/* LEFT - Metrics */}

                  <BlockStack
                    gap="300"
                    {...({ className: "dashboard-node-094" } as any)}
                  >
                    {/* Orders */}

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-095" } as any)}
                    >
                      <Text
                        as="p"
                        variant="bodyMd"
                        tone="subdued"
                        {...({ className: "dashboard-node-096" } as any)}
                      >
                        Orders
                      </Text>

                      <InlineStack
                        gap="200"
                        blockAlign="center"
                        {...({ className: "dashboard-node-097" } as any)}
                      >
                        <Text
                          as="p"
                          variant="headingLg"
                          {...({ className: "dashboard-node-098" } as any)}
                        >
                          {performance.orders}
                        </Text>

                        <Text
                          as="span"

                          variant="bodySm"

                          tone={
                            performance.ordersChange >= 0
                              ? "success"
                              : "critical"
                          }

                          {...({ className: "dashboard-node-099" } as any)}
                        >
                          {performance.ordersChange >= 0 ? "↑" : "↓"}{" "}
                          {Math.abs(performance.ordersChange).toFixed(0)}%
                        </Text>
                      </InlineStack>
                    </BlockStack>

                    {/* Revenue */}

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-100" } as any)}
                    >
                      <Text
                        as="p"
                        variant="bodyMd"
                        tone="subdued"
                        {...({ className: "dashboard-node-101" } as any)}
                      >
                        Revenue
                      </Text>

                      <InlineStack
                        gap="200"
                        blockAlign="center"
                        {...({ className: "dashboard-node-102" } as any)}
                      >
                        <Text
                          as="p"
                          variant="headingLg"
                          {...({ className: "dashboard-node-103" } as any)}
                        >
                          {formatCurrency(performance.revenue)}
                        </Text>

                        <Text
                          as="span"

                          variant="bodySm"

                          tone={
                            performance.revenueChange >= 0
                              ? "success"
                              : "critical"
                          }

                          {...({ className: "dashboard-node-104" } as any)}
                        >
                          {performance.revenueChange >= 0 ? "↑" : "↓"}{" "}
                          {Math.abs(performance.revenueChange).toFixed(0)}%
                        </Text>
                      </InlineStack>
                    </BlockStack>

                    {/* Bundle order rate */}

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-105" } as any)}
                    >
                      <Text
                        as="p"
                        variant="bodyMd"
                        tone="subdued"
                        {...({ className: "dashboard-node-106" } as any)}
                      >
                        Bundle Order Rate
                      </Text>

                      <InlineStack
                        gap="200"
                        blockAlign="center"
                        {...({ className: "dashboard-node-107" } as any)}
                      >
                        <Text
                          as="p"
                          variant="headingLg"
                          {...({ className: "dashboard-node-108" } as any)}
                        >
                          {performance.conversionRate.toFixed(1)}%
                        </Text>

                        <Text
                          as="span"

                          variant="bodySm"

                          tone={
                            performance.conversionRateChange >= 0
                              ? "success"
                              : "critical"
                          }

                          {...({ className: "dashboard-node-109" } as any)}
                        >
                          {performance.conversionRateChange >= 0 ? "↑" : "↓"}{" "}
                          {Math.abs(performance.conversionRateChange).toFixed(
                            0,
                          )}
                          %
                        </Text>
                      </InlineStack>
                    </BlockStack>
                  </BlockStack>

                  {/* RIGHT - CHART */}

                  <div
                    style={{
                      width: "55%",

                      height: "220px",

                      flexShrink: 0,
                    }}

                    {...({ className: "dashboard-node-110" } as any)}
                  >
                    {performanceChartData.length > 1 ? (
                      <ResponsiveContainer
                        width="100%"
                        height="100%"
                        {...({ className: "dashboard-node-111" } as any)}
                      >
                        <AreaChart
                          data={performanceChartData}

                          margin={{
                            top: 10,

                            right: 10,

                            left: 0,

                            bottom: 0,
                          }}

                          {...({ className: "dashboard-node-112" } as any)}
                        >
                          <Tooltip
                            formatter={
                              ((value: number) => [
                                formatCurrency(Number(value)),

                                "Revenue so far",
                              ]) as any
                            }

                            labelFormatter={() => ""}

                            contentStyle={{
                              fontSize: 12,

                              borderRadius: 8,

                              border: "1px solid #e5e7eb",
                            }}

                            {...({ className: "dashboard-node-113" } as any)}
                          />

                          <Area
                            type="monotone"

                            dataKey="value"

                            stroke="#8B5CF6"

                            strokeWidth={2}

                            fill="#8B5CF6"

                            fillOpacity={0.12}

                            dot={false}

                            activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}

                            {...({ className: "dashboard-node-114" } as any)}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div
                        style={{
                          height: "100%",

                          display: "flex",

                          alignItems: "center",

                          justifyContent: "center",
                        }}

                        {...({ className: "dashboard-node-115" } as any)}
                      >
                        <Text
                          as="p"
                          variant="bodySm"
                          tone="subdued"
                          {...({ className: "dashboard-node-116" } as any)}
                        >
                          Not enough data yet this month
                        </Text>
                      </div>
                    )}
                  </div>
                </InlineStack>
              </BlockStack>
            </Card>

            <Card {...({ className: "dashboard-node-117" } as any)}>
              <BlockStack
                gap="400"
                {...({ className: "dashboard-node-118" } as any)}
              >
                {/* Header */}

                <InlineStack
                  gap="200"
                  blockAlign="center"
                  {...({ className: "dashboard-node-119" } as any)}
                >
                  <Box
                    width="20px"
                    {...({ className: "dashboard-node-120" } as any)}
                  >
                    <Icon
                      source={ChartVerticalIcon}
                      {...({ className: "dashboard-node-121" } as any)}
                    />
                  </Box>

                  <Text
                    as="h3"
                    variant="headingMd"
                    {...({ className: "dashboard-node-122" } as any)}
                  >
                    Top Performing Bundle
                  </Text>
                </InlineStack>

                {/* Bundle Details */}

                {topBundle ? (
                  <InlineStack
                    gap="300"
                    blockAlign="center"
                    {...({ className: "dashboard-node-123" } as any)}
                  >
                    {/* Product Image */}

                    <div
                      style={{
                        width: "100px",
                        minWidth: "100px",
                        height: "100px",
                        borderRadius: "12px",
                        overflow: "hidden",
                      }}
                      {...({ className: "dashboard-node-124" } as any)}
                    >
                      <img
                        src={
                          getBundleLogoByType(topBundle.bundleType) ??
                          bundleTypeImages[
                            topBundle.name as keyof typeof bundleTypeImages
                          ] ??
                          "/bundle-logo/Quantity-break.png"
                        }

                        alt={topBundle.name}

                        style={{
                          width: "100%",

                          height: "100%",

                          objectFit: "cover",
                        }}

                        {...({ className: "dashboard-node-125" } as any)}
                      />
                    </div>

                    {/* Bundle Information */}

                    <BlockStack
                      gap="150"
                      {...({ className: "dashboard-node-126" } as any)}
                    >
                      <Text
                        as="h4"
                        variant="headingMd"
                        {...({ className: "dashboard-node-127" } as any)}
                      >
                        {topBundle.title}
                      </Text>

                      <Text
                        as="p"
                        variant="bodyMd"
                        tone="subdued"
                        {...({ className: "dashboard-node-128" } as any)}
                      >
                        {topBundle.orders} Order
                        {topBundle.orders !== 1 ? "s" : ""}
                      </Text>

                      <Text
                        as="p"
                        variant="bodyMd"
                        tone="magic"
                        {...({ className: "dashboard-node-129" } as any)}
                      >
                        {formatCurrency(topBundle.revenue)} Revenue
                      </Text>
                    </BlockStack>
                  </InlineStack>
                ) : (
                  <Box
                    paddingBlockStart="200"
                    paddingBlockEnd="200"
                    {...({ className: "dashboard-node-130" } as any)}
                  >
                    <Text
                      as="p"
                      variant="bodyMd"
                      tone="subdued"
                      {...({ className: "dashboard-node-131" } as any)}
                    >
                      No bundle orders yet this month.
                    </Text>
                  </Box>
                )}

                {/* Analytics Button */}

                <div className="violet-button-wrapper-1 nr-analytics-action dashboard-node-132">
                  <Button
                    fullWidth
                    onClick={() => navigate("/app/analytics")}
                    {...({ className: "dashboard-node-133" } as any)}
                  >
                    View All Analytics
                  </Button>
                </div>
              </BlockStack>
            </Card>

            <Card
              padding="400"
              {...({ className: "dashboard-node-134" } as any)}
            >
              <BlockStack
                gap="400"
                {...({ className: "dashboard-node-135" } as any)}
              >
                {/* Header */}

                <InlineStack
                  gap="200"
                  blockAlign="center"
                  {...({ className: "dashboard-node-136" } as any)}
                >
                  <Box
                    width="20px"
                    {...({ className: "dashboard-node-137" } as any)}
                  >
                    <Icon
                      source={PlayIcon}
                      tone="base"
                      {...({ className: "dashboard-node-138" } as any)}
                    />
                  </Box>

                  <Text
                    as="h2"
                    variant="headingMd"
                    fontWeight="bold"
                    {...({ className: "dashboard-node-139" } as any)}
                  >
                    Quick Actions
                  </Text>
                </InlineStack>

                {/* Static Items List */}

                <BlockStack
                  gap="200"
                  {...({ className: "dashboard-node-140" } as any)}
                >
                  {/* Item 1 */}

                  <div
                    onClick={() => navigate("/app/bundles/new")}

                    style={{ cursor: "pointer", paddingBlock: "8px" }}

                    {...({ className: "dashboard-node-141" } as any)}
                  >
                    <InlineStack
                      align="space-between"
                      blockAlign="center"
                      {...({ className: "dashboard-node-142" } as any)}
                    >
                      <InlineStack
                        gap="300"
                        blockAlign="center"
                        {...({ className: "dashboard-node-143" } as any)}
                      >
                        <Box
                          background="bg-fill-magic-secondary"

                          borderRadius="200"

                          padding="200"

                          {...({ className: "dashboard-node-144" } as any)}
                        >
                          <Box
                            width="20px"
                            {...({ className: "dashboard-node-145" } as any)}
                          >
                            <Icon
                              source={PlusIcon}
                              tone="magic"
                              {...({ className: "dashboard-node-146" } as any)}
                            />
                          </Box>
                        </Box>

                        <Text
                          as="span"
                          variant="bodyMd"
                          fontWeight="medium"
                          {...({ className: "dashboard-node-147" } as any)}
                        >
                          Create New Bundle
                        </Text>
                      </InlineStack>

                      <Button
                        variant="plain"

                        icon={ChevronRightIcon}

                        accessibilityLabel="Create New Bundle"

                        {...({ className: "dashboard-node-148" } as any)}
                      />
                    </InlineStack>
                  </div>

                  <Divider {...({ className: "dashboard-node-149" } as any)} />

                  {/* Item 2 */}

                  <div
                    onClick={() => navigate("/app/bundles/")}

                    style={{ cursor: "pointer", paddingBlock: "8px" }}

                    {...({ className: "dashboard-node-150" } as any)}
                  >
                    <InlineStack
                      align="space-between"
                      blockAlign="center"
                      {...({ className: "dashboard-node-151" } as any)}
                    >
                      <InlineStack
                        gap="300"
                        blockAlign="center"
                        {...({ className: "dashboard-node-152" } as any)}
                      >
                        <Box
                          background="bg-fill-magic-secondary"

                          borderRadius="200"

                          padding="200"

                          {...({ className: "dashboard-node-153" } as any)}
                        >
                          <Box
                            width="20px"
                            {...({ className: "dashboard-node-154" } as any)}
                          >
                            <Icon
                              source={ConnectIcon}
                              tone="magic"
                              {...({ className: "dashboard-node-155" } as any)}
                            />
                          </Box>
                        </Box>

                        <Text
                          as="span"
                          variant="bodyMd"
                          fontWeight="medium"
                          {...({ className: "dashboard-node-156" } as any)}
                        >
                          Manage Bundles
                        </Text>
                      </InlineStack>

                      <Button
                        variant="plain"

                        icon={ChevronRightIcon}

                        accessibilityLabel="Manage Bundles"

                        {...({ className: "dashboard-node-157" } as any)}
                      />
                    </InlineStack>
                  </div>

                  <Divider {...({ className: "dashboard-node-158" } as any)} />

                  {/* Item 3 */}

                  <div
                    onClick={() => navigate("/app/analytics")}

                    style={{ cursor: "pointer", paddingBlock: "8px" }}

                    {...({ className: "dashboard-node-159" } as any)}
                  >
                    <InlineStack
                      align="space-between"
                      blockAlign="center"
                      {...({ className: "dashboard-node-160" } as any)}
                    >
                      <InlineStack
                        gap="300"
                        blockAlign="center"
                        {...({ className: "dashboard-node-161" } as any)}
                      >
                        <Box
                          background="bg-fill-magic-secondary"

                          borderRadius="200"

                          padding="200"

                          {...({ className: "dashboard-node-162" } as any)}
                        >
                          <Box
                            width="20px"
                            {...({ className: "dashboard-node-163" } as any)}
                          >
                            <Icon
                              source={ChartLineIcon}
                              tone="magic"
                              {...({ className: "dashboard-node-164" } as any)}
                            />
                          </Box>
                        </Box>

                        <Text
                          as="span"
                          variant="bodyMd"
                          fontWeight="medium"
                          {...({ className: "dashboard-node-165" } as any)}
                        >
                          View Analytics
                        </Text>
                      </InlineStack>

                      <Button
                        variant="plain"

                        icon={ChevronRightIcon}

                        accessibilityLabel="View Analytics"

                        {...({ className: "dashboard-node-166" } as any)}
                      />
                    </InlineStack>
                  </div>

                  <Divider {...({ className: "dashboard-node-167" } as any)} />

                  {/* Item 4 */}

                  <div
                    onClick={() => navigate("/app/settings1")}

                    style={{ cursor: "pointer", paddingBlock: "8px" }}

                    {...({ className: "dashboard-node-168" } as any)}
                  >
                    <InlineStack
                      align="space-between"
                      blockAlign="center"
                      {...({ className: "dashboard-node-169" } as any)}
                    >
                      <InlineStack
                        gap="300"
                        blockAlign="center"
                        {...({ className: "dashboard-node-170" } as any)}
                      >
                        <Box
                          background="bg-fill-magic-secondary"

                          borderRadius="200"

                          padding="200"

                          {...({ className: "dashboard-node-171" } as any)}
                        >
                          <Box
                            width="20px"
                            {...({ className: "dashboard-node-172" } as any)}
                          >
                            <Icon
                              source={SettingsIcon}
                              tone="magic"
                              {...({ className: "dashboard-node-173" } as any)}
                            />
                          </Box>
                        </Box>

                        <Text
                          as="span"
                          variant="bodyMd"
                          fontWeight="medium"
                          {...({ className: "dashboard-node-174" } as any)}
                        >
                          App Settings
                        </Text>
                      </InlineStack>

                      <Button
                        variant="plain"

                        icon={ChevronRightIcon}

                        accessibilityLabel="App Settings"

                        {...({ className: "dashboard-node-175" } as any)}
                      />
                    </InlineStack>
                  </div>
                </BlockStack>
              </BlockStack>
            </Card>
          </InlineGrid>
        </Box>

        {canUpgrade && (
        <Box
          paddingBlockStart="600"
          {...({ className: "dashboard-node-176" } as any)}
        >
          <BlockStack {...({ className: "dashboard-node-177" } as any)}>
            <div className="nr-upgrade-card dashboard-node-178">
              <Card
                background="bg-fill-magic-secondary"
                {...({ className: "dashboard-node-179" } as any)}
              >
                <InlineStack
                  align="space-between"
                  blockAlign="center"
                  gap="400"
                  {...({ className: "dashboard-node-180" } as any)}
                >
                  {/* Left Content */}

                  <InlineStack
                    gap="400"
                    blockAlign="center"
                    {...({ className: "dashboard-node-181" } as any)}
                  >
                    <Box
                      background="bg-fill-magic"

                      borderRadius="300"

                      padding="300"

                      {...({ className: "dashboard-node-182" } as any)}
                    >
                      <Box
                        width="24px"
                        {...({ className: "dashboard-node-183" } as any)}
                      >
                        {/* Custom Crown SVG to match the screenshot icon */}

                        <svg
                          viewBox="0 0 24 24"

                          fill="none"

                          stroke="white"

                          strokeWidth="2"

                          strokeLinecap="round"

                          strokeLinejoin="round"

                          {...({ className: "dashboard-node-184" } as any)}
                        >
                          <path
                            d="m2 4 3 12h14l3-12-6 7-4-8-4 8-6-7z"
                            {...({ className: "dashboard-node-185" } as any)}
                          />

                          <path
                            d="M5 20h14"
                            {...({ className: "dashboard-node-186" } as any)}
                          />
                        </svg>
                      </Box>
                    </Box>

                    <BlockStack
                      gap="100"
                      {...({ className: "dashboard-node-187" } as any)}
                    >
                      <Text
                        as="h2"
                        variant="headingSm"
                        fontWeight="bold"
                        {...({ className: "dashboard-node-188" } as any)}
                      >
                        Upgrade to Unlock Premium Features
                      </Text>

                      <Text
                        as="p"
                        variant="bodySm"
                        tone="subdued"
                        {...({ className: "dashboard-node-189" } as any)}
                      >
                        Get advanced analytics, priority support, and exclusive
                        features.
                      </Text>
                    </BlockStack>
                  </InlineStack>

                  <button
                    onClick={() => navigate("/app/billing")}

                    style={{
                      background: "#5733d6",

                      color: "#ffff",

                      border: "none",

                      borderRadius: 8,

                      padding: "9px 20px",

                      fontWeight: 400,

                      fontSize: 14,

                      cursor: "pointer",

                      whiteSpace: "nowrap",

                      flexShrink: 0,

                      display: "flex",

                      alignItems: "center",

                      justifyContent: "center",

                      gap: "6px",
                    }}

                    {...({ className: "dashboard-node-190" } as any)}
                  >
                    Upgrade Now
                    <Icon
                      source={ArrowDiagonalIcon}
                      {...({ className: "dashboard-node-191" } as any)}
                    />
                  </button>
                </InlineStack>
              </Card>
            </div>
          </BlockStack>
        </Box>
        )}

        {/* =============19.10.2026==Recommand apps================= */}
        <Box paddingBlockStart="600">
          <RecommendedApps />
        </Box>
        {/* =============19.10.2026==Recommand apps================= */}
      </div>
    </Page>
  );
}
