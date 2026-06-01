//v1


// import { json, type LoaderFunctionArgs } from "@remix-run/node";
// import { authenticate } from "../shopify.server";
// import { useState } from "react";
// import { Outlet, useNavigate } from "@remix-run/react";
// import {
//   InlineGrid, Card, Text, Box, Icon, Page,
// } from "@shopify/polaris";
// import {
//   SettingsIcon, ReceiptDollarIcon, ChartHistogramFullIcon,
//   ProductIcon, AirplaneIcon, CollectionIcon, DiscountIcon,
// } from "@shopify/polaris-icons";

// export const loader = async ({ request }: LoaderFunctionArgs) => {
//   await authenticate.admin(request);
//   return json({});
// };

// const settingsCards = [
//   {
//     title: "General settings",
//     description: "Branding & app embed",
//     icon: SettingsIcon,
//     path: "/app/settings/general",
//     active: true,
//   },
//   {
//     title: "Classic bundle colors",
//     description: "Coming soon...",
//     icon: ProductIcon,
//     active: false,
//   },
//   {
//     title: "Mix & Match bundle colors",
//     description: "Coming soon...",
//     icon: AirplaneIcon,
//     active: false,
//   },
//   {
//     title: "Sectioned mix & match bundle colors",
//     description: "Coming soon...",
//     icon: CollectionIcon,
//     active: false,
//   },
//   {
//     title: "Volume discount colors",
//     description: "Colors used for volume discounts",
//     icon: ReceiptDollarIcon,
//     path: "/app/settings/vol?widget=volume-widget",
//     active: true,
//   },
//   {
//     title: "Discount popup colors",
//     description: "Coming soon...",
//     icon: DiscountIcon,
//     active: false,
//   },
//   {
//     title: "Quantity break colors",
//     description: "Colors used for quantity breaks",
//     icon: ChartHistogramFullIcon,
//     path: "/app/settings/qty?widget=bundler-widget",
//     active: true,
//   },
// ];

// export default function SettingsIndex() {
//   const [hovered, setHovered] = useState<number | null>(null);
//   const navigate = useNavigate();

//   return (
//     <>
//     <Outlet />
//     <Page
//       title="Settings"
//       subtitle="Manage your bundle kit configuration"
//     >
//       <Box paddingBlockStart="400">
//         <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="400">
//           {settingsCards.map((item, index) => (
//             <div
//               key={index}
//               onClick={() => {
//                 if (item.active && item.path) {
//                   navigate(item.path);
//                 } else {
//                   alert("Coming soon...");
//                 }
//               }}
//               style={{
//                 cursor: "pointer",
//                 transition: "all 0.25s ease",
//                 opacity: item.active ? 1 : 0.6,
//               }}
//               onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-4px)"; }}
//               onMouseLeave={e => { e.currentTarget.style.transform = "translateY(0px)"; }}
//             >
//               <Card roundedAbove="sm">
//                 <div
//                   style={{
//                     height: "80px",
//                     display: "flex",
//                     alignItems: "center",
//                     padding: "5px",
//                     backgroundColor: hovered === index ? "#f3f3f3" : "#ffffff",
//                     transition: "background-color 0.25s ease",
//                     borderRadius: "12px",
//                   }}
//                   onMouseEnter={() => setHovered(index)}
//                   onMouseLeave={() => setHovered(null)}
//                 >
//                   <div style={{
//                     minWidth: "40px", width: "40px", height: "40px",
//                     borderRadius: "5px", background: "#f1f5ff",
//                     display: "flex", alignItems: "center", justifyContent: "center",
//                     marginRight: "16px",
//                   }}>
//                     <Icon source={item.icon} tone="base" />
//                   </div>
//                   <div>
//                     <Text as="h3" variant="headingMd" tone="success">{item.title}</Text>
//                     <div style={{ marginTop: "4px" }}>
//                       <Text as="p" tone="subdued">{item.description}</Text>
//                     </div>
//                   </div>
//                 </div>
//               </Card>
//             </div>
//           ))}
//         </InlineGrid>
//       </Box>
//     </Page>
    
//     </>
//   );
// }


import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { useState } from "react";
import { useNavigate, Outlet, useLocation } from "@remix-run/react";
import {
  InlineGrid, Card, Text, Box, Icon, Page,
} from "@shopify/polaris";
import {
  SettingsIcon, ReceiptDollarIcon, ChartHistogramFullIcon,
  ProductIcon, AirplaneIcon, CollectionIcon, DiscountIcon,
} from "@shopify/polaris-icons";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return json({});
};

const settingsCards = [
  {
    title: "General settings",
    description: "Branding & app embed",
    icon: SettingsIcon,
    path: "/app/settings/general",
    active: true,
  },
  {
    title: "Classic bundle colors",
    description: "Coming soon...",
    icon: ProductIcon,
    active: false,
  },
  {
    title: "Mix & Match bundle colors",
    description: "Coming soon...",
    icon: AirplaneIcon,
    active: false,
  },
  {
    title: "Sectioned mix & match bundle colors",
    description: "Coming soon...",
    icon: CollectionIcon,
    active: false,
  },
  {
    title: "Volume discount colors",
    description: "Colors used for volume discounts",
    icon: ReceiptDollarIcon,
    path: "/app/settings/vol?widget=volume-widget",
    active: true,
  },
  {
    title: "Discount popup colors",
    description: "Coming soon...",
    icon: DiscountIcon,
    active: false,
  },
  {
    title: "Quantity break colors",
    description: "Colors used for quantity breaks",
    icon: ChartHistogramFullIcon,
    path: "/app/settings/qty?widget=bundler-widget",
    active: true,
  },
];

export default function SettingsLayout() {
  const [hovered, setHovered] = useState<number | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  // If we're on a sub-route, just render the Outlet
  const isSubRoute = location.pathname !== "/app/settings";
  if (isSubRoute) {
    return <Outlet />;
  }

  return (
    <Page
      title="Settings"
      subtitle="Manage your bundle kit configuration"
    >
      <Box paddingBlockStart="400">
        <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="400">
          {settingsCards.map((item, index) => (
            <div
              key={index}
              onClick={() => {
                if (item.active && item.path) {
                  navigate(item.path);
                } else {
                  alert("Coming soon...");
                }
              }}
              style={{
                cursor: "pointer",
                transition: "all 0.25s ease",
                opacity: item.active ? 1 : 0.6,
              }}
              onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-4px)"; }}
              onMouseLeave={e => { e.currentTarget.style.transform = "translateY(0px)"; }}
            >
              <Card roundedAbove="sm">
                <div
                  style={{
                    height: "80px",
                    display: "flex",
                    alignItems: "center",
                    padding: "5px",
                    backgroundColor: hovered === index ? "#f3f3f3" : "#ffffff",
                    transition: "background-color 0.25s ease",
                    borderRadius: "12px",
                  }}
                  onMouseEnter={() => setHovered(index)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <div style={{
                    minWidth: "40px", width: "40px", height: "40px",
                    borderRadius: "5px", background: "#f1f5ff",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    marginRight: "16px",
                  }}>
                    <Icon source={item.icon} tone="base" />
                  </div>
                  <div>
                    <Text as="h3" variant="headingMd" tone="success">{item.title}</Text>
                    <div style={{ marginTop: "4px" }}>
                      <Text as="p" tone="subdued">{item.description}</Text>
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          ))}
        </InlineGrid>
      </Box>
    </Page>
  );
}