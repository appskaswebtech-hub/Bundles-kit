//v1

// import type { HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
// import { json } from "@remix-run/node";
// import { Link, Outlet, useLoaderData, useRouteError } from "@remix-run/react";
// import { boundary } from "@shopify/shopify-app-remix/server";
// import { AppProvider } from "@shopify/shopify-app-remix/react";
// import { NavMenu } from "@shopify/app-bridge-react";
// import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
// import { authenticate } from "../shopify.server";

// export const links = () => [{ rel: "stylesheet", href: polarisStyles }];

// export const loader = async ({ request }: LoaderFunctionArgs) => {
//   await authenticate.admin(request);
//   return json({
//     apiKey: process.env.SHOPIFY_API_KEY || "",
//   });
// };

// export default function App() {
//   const { apiKey } = useLoaderData<typeof loader>();

//   return (
//     <AppProvider isEmbeddedApp apiKey={apiKey}>
//       <NavMenu>
//         <Link to="/app" rel="home">Home</Link>
//         <Link to="/app/bundles">Bundles</Link>
//         <Link to="/app/settings">Settings</Link>
//         <Link to="/app/billing">Upgrade to Plans</Link>
//       </NavMenu>
//       <Outlet />
//     </AppProvider>
//   );
// }

// export function ErrorBoundary() {
//   return boundary.error(useRouteError());
// }

// export const headers: HeadersFunction = (headersArgs) => {
//   return boundary.headers(headersArgs);
// };


import type { HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, Outlet, useLoaderData, useRouteError, useLocation } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { AppProvider } from "@shopify/shopify-app-remix/react";
import { NavMenu } from "@shopify/app-bridge-react";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import { authenticate } from "../shopify.server";
import { BillingGate } from "../components/BillingGate";
import { checkAppAccess } from "../utils/checkAccess.server";

export const links = () => [{ rel: "stylesheet", href: polarisStyles }];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, billing } = await authenticate.admin(request);
  const access = await checkAppAccess(admin, billing);
  return json({
    apiKey: process.env.SHOPIFY_API_KEY || "",
    hasAccess: access.hasAccess,
  });
};

// These routes never show billing popup
const EXEMPT_ROUTES = [
  // "/app/settings",
  "/app/billing",
];

export default function App() {
  const { apiKey, hasAccess } = useLoaderData<typeof loader>();
  const location = useLocation();

  const isExempt =
    // location.pathname === "/app" ||
    EXEMPT_ROUTES.some((r) => location.pathname.startsWith(r));

  return (
    <AppProvider isEmbeddedApp apiKey={apiKey}>
      <NavMenu>
        <Link to="/app" rel="home">Home</Link>
        <Link to="/app/bundles">Bundles</Link>
        <Link to="/app/settings">Settings</Link>
        <Link to="/app/billing">Upgrade to Plans</Link>
      </NavMenu>
      <BillingGate hasAccess={hasAccess || isExempt}>
        <Outlet />
      </BillingGate>
    </AppProvider>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};