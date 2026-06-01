// import type { LoaderFunctionArgs } from "@remix-run/node";
// import { checkAppAccess } from '../utils/checkAccess.server';
// import { json } from "@remix-run/node";
// import { useLoaderData, useNavigate } from "@remix-run/react";
// import {
//   Page,
//   Layout,
//   Text,
//   Card,
//   BlockStack,
//   Box,
//   InlineStack,
//   Badge,
//   Banner,
//   Button,
//   InlineGrid,
//   Icon,
// } from "@shopify/polaris";
// import {
//   PackageIcon,
//   ChartVerticalIcon,
//   PlusIcon,
// } from "@shopify/polaris-icons";
// import { authenticate } from "../shopify.server";
// import db from "../db.server";

// // export const loader = async ({ request }: LoaderFunctionArgs) => {
// // const { session } = await authenticate.admin(request);
// //   const shop = session.shop;
// //   const totalBundles = await db.bundle.count({ where: { shop } });
// //   const activeBundles = await db.bundle.count({ where: { shop, status: "ACTIVE" } });
// //   const pausedBundles = await db.bundle.count({ where: { shop, status: "PAUSED" } });

// //   const recentBundles = await db.bundle.findMany({
// //     where: { shop },
// //     orderBy: { createdAt: "desc" },
// //     take: 5,
// //     include: { quantityBreaks: true },
// //   });

// //   return json({ shop, totalBundles, activeBundles, pausedBundles, recentBundles });
// // };



// // -----------A---------------
// export const loader = async ({ request }: LoaderFunctionArgs) => {
//   const { admin, billing, session } = await authenticate.admin(request);

//   const access = await checkAppAccess(admin, billing);
// const { hasAccess, storePlan, activePlan, isDevStore } = access;

//   const shop = session.shop;

//   // If the store does not have access, return a flag
//  if (!hasAccess) {
//   return json({ 
//     hasAccess: false,
//     shopName: shop,
//     storePlan: access.storePlan, // plans.js se aayega
//   });
// }

//   // Proceed with loading the normal data for the dashboard
//   const totalBundles = await db.bundle.count({ where: { shop } });
//   const activeBundles = await db.bundle.count({ where: { shop, status: "ACTIVE" } });
//   const pausedBundles = await db.bundle.count({ where: { shop, status: "PAUSED" } });

//   const recentBundles = await db.bundle.findMany({
//     where: { shop },
//     orderBy: { createdAt: "desc" },
//     take: 5,
//     include: { quantityBreaks: true },
//   });

//   return json({
//     hasAccess: true,
//     totalBundles,
//     activeBundles,
//     pausedBundles,
//     recentBundles,
//     shopName : shop
//   });
// }
// // -----------A---------------




// export default function Index() {
// const data = useLoaderData<typeof loader>();
// const { totalBundles, activeBundles, pausedBundles, recentBundles } = data;
//   const navigate = useNavigate();
//   // ----------------------
// console.log("LOADER DATA:", data);
// if(!data.hasAccess){
//  return (
//   <Page>
//     <Banner status="critical" title="Access Restricted">

//       <BlockStack gap="200">
        
//         <Text as="p">
//           Your store <b>{data.shopName}</b> is currently on{" "}
//           <b>{data.storePlan}</b> plan.
//         </Text>

//         <Text as="p">
//           This app is only available for stores with the{" "}
//           <b>Advanced App Plan</b>.
//         </Text>

//         <Text as="p">
//           You currently do not have an active subscription, so access to
//           Bundles is disabled.
//         </Text>

//         <Text as="p">
//           Once you upgrade, all features (Bundles, Quantity Breaks, Settings)
//           will be unlocked immediately.
//         </Text>

//         <Button primary url="/app/billing">
//           Upgrade to Advanced Plan
//         </Button>

//       </BlockStack>

//     </Banner>
//   </Page>
// );
// }
// // ---------------------------
//   return (
//     <Page title="Dashboard">
//       <BlockStack gap="600">
//         {/* Welcome Banner */}
//         {totalBundles === 0 && (
//           <Banner
//             title="Get started with Bundler"
//             tone="info"
//             action={{ content: "Create bundle", onAction: () => navigate("/app/bundles/new") }}
//           >
//             <p>
//               Create your first quantity breaks bundle to offer bulk discounts
//               and increase your average order value.
//             </p>
//           </Banner>
//         )}

//         {/* Stats Cards */}
//         <InlineGrid columns={3} gap="400">
//           <Card>
//             <BlockStack gap="200">
//               <InlineStack align="space-between" blockAlign="center">
//                 <Text as="h3" variant="headingSm" tone="subdued">
//                   Total Bundles
//                 </Text>
//                 <Icon source={PackageIcon} tone="base" />
//               </InlineStack>
//               <Text as="p" variant="headingXl">
//                 {totalBundles}
//               </Text>
//             </BlockStack>
//           </Card>
//           <Card>
//             <BlockStack gap="200">
//               <InlineStack align="space-between" blockAlign="center">
//                 <Text as="h3" variant="headingSm" tone="subdued">
//                   Active Bundles
//                 </Text>
//                 <Icon source={ChartVerticalIcon} tone="success" />
//               </InlineStack>
//               <Text as="p" variant="headingXl">
//                 {activeBundles}
//               </Text>
//             </BlockStack>
//           </Card>
//           <Card>
//             <BlockStack gap="200">
//               <InlineStack align="space-between" blockAlign="center">
//                 <Text as="h3" variant="headingSm" tone="subdued">
//                   Paused Bundles
//                 </Text>
//                 <Icon source={PackageIcon} tone="caution" />
//               </InlineStack>
//               <Text as="p" variant="headingXl">
//                 {pausedBundles}
//               </Text>
//             </BlockStack>
//           </Card>
//         </InlineGrid>

//         {/* Recent Bundles */}
//         <Card>
//           <BlockStack gap="400">
//             <InlineStack align="space-between" blockAlign="center">
//               <Text as="h2" variant="headingMd">
//                 Recent Bundles
//               </Text>
//               <Button
//                 icon={PlusIcon}
//                 variant="primary"
//                 onClick={() => navigate("/app/bundles/new")}
//               >
//                 Create bundle
//               </Button>
//             </InlineStack>

//             {recentBundles.length === 0 ? (
//               <Box paddingBlockStart="400" paddingBlockEnd="400">
//                 <BlockStack gap="200" inlineAlign="center">
//                   <Text as="p" tone="subdued" alignment="center">
//                     No bundles yet. Create your first bundle to get started.
//                   </Text>
//                 </BlockStack>
//               </Box>
//             ) : (
//               <BlockStack gap="300">
//                 {recentBundles.map((bundle: any) => (
//                   <Box
//                     key={bundle.id}
//                     padding="300"
//                     borderWidth="025"
//                     borderColor="border"
//                     borderRadius="200"
//                   >
//                     <InlineStack align="space-between" blockAlign="center">
//                       <InlineStack gap="300" blockAlign="center">
//                         <BlockStack gap="100">
//                           <Text as="span" variant="bodyMd" fontWeight="semibold">
//                             {bundle.name}
//                           </Text>
//                           <Text as="span" variant="bodySm" tone="subdued">
//                             {bundle.quantityBreaks.length} quantity break
//                             {bundle.quantityBreaks.length !== 1 ? "s" : ""}
//                           </Text>
//                         </BlockStack>
//                       </InlineStack>
//                       <InlineStack gap="300" blockAlign="center">
//                         <Badge
//                           tone={
//                             bundle.status === "ACTIVE"
//                               ? "success"
//                               : bundle.status === "PAUSED"
//                               ? "warning"
//                               : "info"
//                           }
//                         >
//                           {bundle.status}
//                         </Badge>
//                         <Button
//                           variant="plain"
//                           onClick={() => navigate(`/app/bundles/${bundle.id}`)}
//                         >
//                           Edit
//                         </Button>
//                       </InlineStack>
//                     </InlineStack>
//                   </Box>
//                 ))}
//               </BlockStack>
//             )}
//           </BlockStack>
//         </Card>
//       </BlockStack>
//     </Page>
//   );
// }


import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page, Text, Card, BlockStack, Box,
  InlineStack, Badge, Banner, Button, InlineGrid, Icon,
} from "@shopify/polaris";
import {
  PackageIcon, ChartVerticalIcon, PlusIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { checkAppAccess } from "../utils/checkAccess.server";
import db from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, billing, session } = await authenticate.admin(request);

  const access = await checkAppAccess(admin, billing);
  const shop = session.shop;

  if (!access.hasAccess) {
    return json({
      hasAccess: false,
      shopName: shop,
      storePlan: access.storePlan,
      totalBundles: 0,
      activeBundles: 0,
      pausedBundles: 0,
      recentBundles: [],
    });
  }

  const totalBundles = await db.bundle.count({ where: { shop } });
  const activeBundles = await db.bundle.count({ where: { shop, status: "ACTIVE" } });
  const pausedBundles = await db.bundle.count({ where: { shop, status: "PAUSED" } });
  const recentBundles = await db.bundle.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
    take: 5,
    include: { quantityBreaks: true },
  });

  return json({
    hasAccess: true,
    totalBundles,
    activeBundles,
    pausedBundles,
    recentBundles,
    shopName: shop,
    storePlan: access.storePlan,
  });
};

export default function Index() {
  const data = useLoaderData<typeof loader>();
  const navigate = useNavigate();

  console.log("LOADER DATA:", data);

  // BillingGate in app.tsx shows the popup — just return null here
  if (!data.hasAccess) return null;

  const { totalBundles, activeBundles, pausedBundles, recentBundles } = data;

  return (
    <Page title="Dashboard">
      <BlockStack gap="600">
        {totalBundles === 0 && (
          <Banner
            title="Get started with Bundler"
            tone="info"
            action={{ content: "Create bundle", onAction: () => navigate("/app/bundles/new") }}
          >
            <p>
              Create your first quantity breaks bundle to offer bulk discounts
              and increase your average order value.
            </p>
          </Banner>
        )}

        <InlineGrid columns={3} gap="400">
          <Card>
            <BlockStack gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingSm" tone="subdued">Total Bundles</Text>
                <Icon source={PackageIcon} tone="base" />
              </InlineStack>
              <Text as="p" variant="headingXl">{totalBundles}</Text>
            </BlockStack>
          </Card>
          <Card>
            <BlockStack gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingSm" tone="subdued">Active Bundles</Text>
                <Icon source={ChartVerticalIcon} tone="success" />
              </InlineStack>
              <Text as="p" variant="headingXl">{activeBundles}</Text>
            </BlockStack>
          </Card>
          <Card>
            <BlockStack gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingSm" tone="subdued">Paused Bundles</Text>
                <Icon source={PackageIcon} tone="caution" />
              </InlineStack>
              <Text as="p" variant="headingXl">{pausedBundles}</Text>
            </BlockStack>
          </Card>
        </InlineGrid>

        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h2" variant="headingMd">Recent Bundles</Text>
              <Button icon={PlusIcon} variant="primary" onClick={() => navigate("/app/bundles/new")}>
                Create bundle
              </Button>
            </InlineStack>

            {recentBundles.length === 0 ? (
              <Box paddingBlockStart="400" paddingBlockEnd="400">
                <BlockStack gap="200" inlineAlign="center">
                  <Text as="p" tone="subdued" alignment="center">
                    No bundles yet. Create your first bundle to get started.
                  </Text>
                </BlockStack>
              </Box>
            ) : (
              <BlockStack gap="300">
                {recentBundles.map((bundle: any) => (
                  <Box key={bundle.id} padding="300" borderWidth="025" borderColor="border" borderRadius="200">
                    <InlineStack align="space-between" blockAlign="center">
                      <InlineStack gap="300" blockAlign="center">
                        <BlockStack gap="100">
                          <Text as="span" variant="bodyMd" fontWeight="semibold">{bundle.name}</Text>
                          <Text as="span" variant="bodySm" tone="subdued">
                            {bundle.quantityBreaks.length} quantity break{bundle.quantityBreaks.length !== 1 ? "s" : ""}
                          </Text>
                        </BlockStack>
                      </InlineStack>
                      <InlineStack gap="300" blockAlign="center">
                        <Badge tone={bundle.status === "ACTIVE" ? "success" : bundle.status === "PAUSED" ? "warning" : "info"}>
                          {bundle.status}
                        </Badge>
                        <Button variant="plain" onClick={() => navigate(`/app/bundles/${bundle.id}`)}>
                          Edit
                        </Button>
                      </InlineStack>
                    </InlineStack>
                  </Box>
                ))}
              </BlockStack>
            )}
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}