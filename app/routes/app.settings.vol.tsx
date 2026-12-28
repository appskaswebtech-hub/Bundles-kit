import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useLoaderData,
  useSubmit,
  useNavigation,
  useActionData,
} from "@remix-run/react";
import { useState } from "react";
import {
  Page,
  Layout,
  Text,
  Card,
  BlockStack,
  InlineStack,
  Divider,
  Button,
  TextField,
  Checkbox,
  Toast,
  Frame,
  Box,
  Badge,
  Banner,
  Popover,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { useThemeWidget } from "../utils/themeWidget";
import { cleanColor, COLOR_FIELDS, COLOR_MESSAGE, isColor } from "../utils/color";
import db from "../db.server";
import { getShopPlanFromDB } from "../utils/planUtils";

interface SettingsForm {
  primary_color: string;
  selected_bg: string;
  badge_bg: string;
  badge_text: string;

  text_color: string;
  border_color: string;
  original_price_color: string;

  margin_top: number;
  margin_bottom: number;

  brandingRemoved: boolean;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

   const url = new URL(request.url);
  
  // ✅ URL se widget type lo, default "volume"
  const widgetType = url.searchParams.get("widget") ?? " ";
 
  // ✅ widgetSettings nahi, Shop table use karo
  let shopRecord = await db.shop.findUnique({
    where: { shopDomain: session.shop },
    include: { settings: true },
  });

  // Agar Shop record hi nahi hai toh create karo
  if (!shopRecord) {
    shopRecord = await db.shop.create({
      data: {
        shopDomain: session.shop,
        planName: "free",
      },
      include: { settings: true },
    });
  }

 const settings = await db.shopSetting.findUnique({
  where: {
    shopId_widgetType: {
      shopId: shopRecord.id,
      widgetType,
    },
  },
});

return json({
   widgetType, 
  settings: settings ?? {   // ✅ null hone pe defaults
    primaryColor: "#3b82f6",
    secondaryColor: "#4a4a6a",
    accentColor: "#1d4ed8",
    backgroundColor: "#ffffff",
    brandingRemoved: false,
  },
  shop: session.shop,
  isAdvanced: (await getShopPlanFromDB(session.shop)).key === "advanced",
});
};

// ─── ACTION ───────────────────────────────────────────────────────────────────

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  // Same check as on the page.
  for (const field of COLOR_FIELDS) {
    const color = cleanColor(formData.get(field));
    if (!isColor(color)) return json({ success: false, error: COLOR_MESSAGE }, { status: 400 });
    formData.set(field, color);
  }
  const widgetType = formData.get("widgetType") as string ?? " ";
  // ✅ Correct table — Shop (not widgetSettings)
  let shopRecord = await db.shop.findUnique({
    where: { shopDomain: session.shop },
  });

  // Agar shop record nahi hai toh pehle banao
  if (!shopRecord) {
    shopRecord = await db.shop.create({
      data: {
        shopDomain: session.shop,
        planName: "free",
      },
    });
  }

  // Ab ShopSetting upsert karo — ab foreign key error nahi aayega
  await db.shopSetting.upsert({
  where: {
    shopId_widgetType: {
      shopId: shopRecord.id,  // ✅ shop.id nahi, shopRecord.id
      widgetType,
    },
  },
 update: {
  primary_color: formData.get("primary_color") as string,
  selected_bg: formData.get("selected_bg") as string,
  badge_bg: formData.get("badge_bg") as string,
  badge_text: formData.get("badge_text") as string,
  text_color: formData.get("text_color") as string,
  border_color: formData.get("border_color") as string,
  original_price_color: formData.get("original_price_color") as string,

  margin_top: Number(formData.get("margin_top")),
  margin_bottom: Number(formData.get("margin_bottom")),

  brandingRemoved:
    formData.get("brandingRemoved") === "true",
},

create: {
  shopId: shopRecord.id,
  widgetType,

  primary_color: formData.get("primary_color") as string,
  selected_bg: formData.get("selected_bg") as string,
  badge_bg: formData.get("badge_bg") as string,
  badge_text: formData.get("badge_text") as string,
  text_color: formData.get("text_color") as string,
  border_color: formData.get("border_color") as string,
  original_price_color: formData.get("original_price_color") as string,

  margin_top: Number(formData.get("margin_top")),
  margin_bottom: Number(formData.get("margin_bottom")),

  brandingRemoved:
    formData.get("brandingRemoved") === "true",
},
});
  return json({ success: true });
};



// ─── COLOR INPUT ──────────────────────────────────────────────────────────────

function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
}) {
  const [popover, setPopover] = useState(false);

  return (
    <BlockStack gap="200">
      <Text variant="bodySm" as="p" fontWeight="semibold">
        {label}
      </Text>
      <InlineStack gap="300" blockAlign="center">
        <Popover
          active={popover}
          onClose={() => setPopover(false)}
          activator={
            <div
              onClick={() => setPopover(!popover)}
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "8px",
                background: value,
                border: "2px solid #e5e7eb",
                cursor: "pointer",
                flexShrink: 0,
              }}
            />
          }
        >
         
          <Box padding="400">
            <input
              type="color"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              style={{ width: "200px", height: "40px", cursor: "pointer" }}
            />
          </Box>
         
        </Popover>
        <TextField
          label=""
          labelHidden
          value={value}
          onChange={onChange}
          onBlur={() => onChange(cleanColor(value))}
          error={!isColor(value)}
          autoComplete="off"
          maxLength={9}
        />
      </InlineStack>
      {!isColor(value) && (
        <Text as="p" variant="bodySm" tone="critical">{COLOR_MESSAGE}</Text>
      )}
    </BlockStack>
  );
}

// ─── LIVE PREVIEW ─────────────────────────────────────────────────────────────

// function LivePreview({ form }: { form: SettingsForm }) {
//   const [selected, setSelected] = useState(0);

//   const rows = [
//     { label: "Buy 2 and get a discount!", price: "$18.00", origPrice: "$20.00", badge: "Save 10%" },
//     { label: "Buy 3 and get a discount!", price: "$25.50", origPrice: "$30.00", badge: "Save 15%" },
//   ];

//   return (
//     <div
//       style={{
//         border: "1px solid #e5e7eb",
//         borderRadius: "10px",
//         overflow: "hidden",
//         background: form.backgroundColor,
//       }}
//     >
//       {/* Title */}
//       <div
//         style={{
//           textAlign: "center",
//           fontWeight: 700,
//           fontSize: "12px",
//           letterSpacing: "0.08em",
//           textTransform: "uppercase",
//           padding: "12px 16px",
//           borderBottom: "1px solid #e5e7eb",
//           color: form.primaryColor,
//           background: "#f9fafb",
//         }}
//       >
//         — BUY IN BULK AND GET A DISCOUNT! —
//       </div>
//       <div
//   style={{
//     padding: "12px",
//     display: "flex",
//     flexDirection: "column",
//     gap: "12px",
//   }}
// >
// {rows.map((row, i) => (
//   <div
//     key={i}
//     onClick={() => setSelected(i)}
//     style={{
//       display: "flex",
//       justifyContent: "space-between",
//       alignItems: "center",

//       padding: "14px 16px",

//       borderRadius: "10px",

//       border: `1.5px solid ${
//         i === selected
//           ? form.primary_color
//           : form.border_color
//       }`,

//       background:
//         i === selected
//           ? form.selected_bg
//           : "#ffffff",

//       cursor: "pointer",

//       boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
//     }}
//   >
//     {/* LEFT */}
//     <div
//       style={{
//         display: "flex",
//         alignItems: "center",
//         gap: "12px",
//       }}
//     >
//       {/* RADIO */}
//       <div
//         style={{
//           width: "18px",
//           height: "18px",
//           borderRadius: "50%",

//           border: `2px solid ${
//             i === selected
//               ? form.primary_color
//               : form.border_color
//           }`,

//           background:
//             i === selected
//               ? form.primary_color
//               : "#ffffff",

//           flexShrink: 0,
//         }}
//       />

//       {/* LABEL */}
//       <span
//         style={{
//           fontSize: "14px",
//           color: form.text_color,
//           fontWeight: 500,
//         }}
//       >
//         {row.label}
//       </span>
//     </div>

//     {/* RIGHT */}
//     <div
//       style={{
//         display: "flex",
//         flexDirection: "column",
//         alignItems: "flex-end",
//         gap: "4px",
//       }}
//     >
//       {/* PRICE */}
//       <div
//         style={{
//           display: "flex",
//           alignItems: "center",
//           gap: "6px",
//         }}
//       >
//         {row.origPrice && (
//           <span
//             style={{
//               fontSize: "12px",
//               color: form.original_price_color,
//               textDecoration: "line-through",
//             }}
//           >
//             {row.origPrice}
//           </span>
//         )}

//         <span
//           style={{
//             fontSize: "14px",
//             fontWeight: 700,
//             color: form.text_color,
//           }}
//         >
//           {row.price}
//         </span>
//       </div>

//       {/* BADGE */}
//       {row.badge && (
//         <span
//           style={{
//             background: form.badge_bg,
//             color: form.badge_text,

//             fontSize: "12px",
//             fontWeight: 600,

//             padding: "6px 12px",

//             borderRadius: "6px",

//             minWidth: "90px",

//             textAlign: "center",
//           }}
//         >
//           {row.badge}
//         </span>
//       )}
//     </div>
//   </div>
// ))}
// </div>
//       {/* Branding */}
//       {!form.brandingRemoved && (
//         <div style={{ textAlign: "center", fontSize: "10px", color: "#d1d5db", padding: "6px 0 10px" }}>
//           Powered by Bundle kit & Quantity Breaks
//         </div>
//       )}
//     </div>
//   );
// }

// ─── LIVE PREVIEW ─────────────────────────────────────────────────────────────

function LivePreview({ form }: { form: SettingsForm }) {
  const [selected, setSelected] = useState(0);

  const rows = [
    { label: "Buy 2 and get a discount!", badge: "Save 10%" },
    { label: "Buy 3 and get a discount!", badge: "Save 15%" },
  ];

  return (
    <div
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: "10px",
        overflow: "hidden",
        background: "#ffffff",
      }}
    >
      {/* Heading */}
      <div
        style={{
          textAlign: "center",
          fontWeight: 700,
          fontSize: "13px",
          letterSpacing: "0.02em",
          padding: "16px 16px 14px",
          color: "#1a1a2e",
        }}
      >
        BUY IN BULK AND GET A DISCOUNT!
      </div>

      {/* Rows */}
      <div
        style={{
          padding: "0 14px 14px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        {rows.map((row, i) => (
          <div
            key={i}
            onClick={() => setSelected(i)}
            style={{
              border: `2px solid ${
                i === selected ? form.primary_color : form.border_color
              }`,
              borderRadius: "10px",
              padding: "14px",
              cursor: "pointer",
              background: i === selected ? form.selected_bg : "#ffffff",
              transition: "all 0.15s ease",
            }}
          >
            {/* Label */}
            <div
              style={{
                fontSize: "13px",
                color: form.text_color,
                fontWeight: 300,
                marginBottom: "10px",
              }}
            >
              {row.label}
            </div>

            {/* Badge (full width pill) */}
            <div
              style={{
                background: form.badge_bg,
                color: form.badge_text,
                textAlign: "center",
                fontWeight: 500,
                fontSize: "13px",
                padding: "2px 0",
                borderRadius: "5px",
                width:"126px"
              }}
            >
              {row.badge}
            </div>
          </div>
        ))}
      </div>

      {/* Branding */}
      {!form.brandingRemoved && (
        <div
          style={{
            textAlign: "center",
            fontSize: "11px",
            color: "#757575",
            padding: "6px 0 12px",
          }}
        >
          Powered by Bundle kit &amp; Quantity Breaks
        </div>
      )}
    </div>
  );
}

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function Settings() {
  const { settings, shop, isAdvanced, widgetType } = useLoaderData<typeof loader>();
  const themeWidget = useThemeWidget("VOLUME_DISCOUNT");
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";

  const [form, setForm] = useState<SettingsForm>({
  primary_color: settings?.primary_color ?? "#5c6ac4",
  selected_bg: settings?.selected_bg ?? "#f0f4ff",
  badge_bg: settings?.badge_bg ?? "#5b2ed8e0",
  badge_text: settings?.badge_text ?? "#ffffff",
  text_color: settings?.text_color ?? "#333333",
  border_color: settings?.border_color ?? "#e0e0e0",
  original_price_color:
    settings?.original_price_color ?? "#999999",
  // Below Advanced the store always shows the branding.
  brandingRemoved: isAdvanced && (settings?.brandingRemoved ?? false),
});
  const [toastActive, setToastActive] = useState(false);

  const updateColor = (field: keyof SettingsForm) => (val: string) =>
    setForm((prev) => ({ ...prev, [field]: val }));

  const handleSave = () => {
  if (!COLOR_FIELDS.every((field) => isColor(form[field]))) {
    document
      .querySelector(".qb-colors [aria-invalid=true]")
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const fd = new FormData();

  fd.append("widgetType", widgetType);

  // COLORS
  fd.append("primary_color", form.primary_color);
  fd.append("selected_bg", form.selected_bg);
  fd.append("badge_bg", form.badge_bg);
  fd.append("badge_text", form.badge_text);
  fd.append("text_color", form.text_color);
  fd.append("border_color", form.border_color);
  fd.append("original_price_color", form.original_price_color);
  // BRANDING
  fd.append("brandingRemoved", String(form.brandingRemoved));

  console.log("FORM DATA:", Object.fromEntries(fd.entries()));

  submit(fd, { method: "post" });
  setToastActive(true);
};

const handleReset = () =>
  setForm({
    primary_color: "#5c6ac4",
    selected_bg: "#f0f4ff",
    badge_bg: "#5b2ed8e0",
    badge_text: "#ffffff",
    text_color: "#070404",
    border_color: "#e0e0e0",
    original_price_color: "#999999",

    margin_top: 16,
    margin_bottom: 16,

    brandingRemoved: false,
  });

const css = `
.Polaris-Page {
  --p-color-bg-fill-brand: #5b2be0;
  --p-color-bg-fill-brand-hover: #4a1fd0;
  --p-color-bg-fill-brand-active: #3f18b8;
  --p-color-border-focus: #5b2be0;
  --p-color-text-link: #5b2be0;
}
.Polaris-Page-Header__PrimaryActionWrapper .Polaris-Button--variantPrimary,
.qb .Polaris-Button--variantPrimary {
  background: linear-gradient(135deg, #5b2be0 0%, #4a1fd0 100%);
  box-shadow: 0 6px 16px rgba(91, 43, 224, 0.3);
  border-radius: 10px;
}
  .Polaris-Page {
    max-width: 1200px !important;
}

body {
    background: radial-gradient(900px 380px at 50% 0%, #f3efff 0%, transparent 70%), linear-gradient(180deg, #f7f5ff 0%, #f5f3fc 100%) !important;
    background-repeat: no-repeat !important;
}
// .qb {
//   --purple-900: #1e1b4b;
//   --purple-600: #5b2be0;
//   --purple-200: #e4dcfb;
//   --purple-100: #eee9fc;
//   --purple-50: #f7f5ff;
//   --green-700: #0f9d3a;
//   --green-100: #dcf7e4;
//   --ink: #0f1230;
//   --muted: #5b6078;
//   --line: #ebe8f5;
//   position: relative;
//   overflow: hidden;
//   padding: 24px;
//   border-radius: 16px;
//   background:
//     radial-gradient(900px 380px at 50% 0%, #f3efff 0%, transparent 70%),
//     linear-gradient(180deg, #f7f5ff 0%, #f5f3fc 100%);
//   font-family: Inter, -apple-system, "Segoe UI", Roboto, sans-serif;
// }
.qb::before,
.qb::after {
  content: "";
  position: absolute;
  border-radius: 50%;
  background: #e6defa;
  opacity: 0.5;
  pointer-events: none;
}
.qb::before { width: 300px; height: 300px; top: -160px; left: -110px; }
.qb::after { width: 260px; height: 260px; bottom: -120px; right: -90px; }
.qb > * { position: relative; z-index: 1; }
.qb .Polaris-Banner { border-radius: 14px; overflow: hidden; }
.qb .Polaris-Divider { --pc-divider-border-color: #ebe8f5; border-color: #ebe8f5; }
.qb-section {
  position: relative;
  overflow: hidden;
  border-radius: 18px;
  background: #fff;
  border: 1.5px solid #e9e5f5;
  box-shadow: 0 10px 30px rgba(91, 43, 224, 0.08);
}
.qb-section::before {
  content: "";
  position: absolute;
  top: -80px;
  right: -70px;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  background: radial-gradient(circle, #eadffb 0%, rgba(234, 223, 251, 0) 70%);
  pointer-events: none;
}
.qb-section > * { position: relative; }
.qb-section .Polaris-ShadowBevel { box-shadow: none; background: transparent; }
.qb-section .Polaris-ShadowBevel::before { display: none; }
.qb-section .Polaris-Box { background: transparent; }
.qb-head { display: flex; align-items: center; gap: 12px; }
.qb-chip {
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 11px;
  background: var(--purple-100);
  color: var(--purple-600);
}
.qb-chip svg { width: 20px; height: 20px; }
.qb-head .Polaris-Text--headingMd { font-weight: 800; color: var(--purple-900); }
.qb-colors {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.qb-colors > * {
  min-width: 0;
  padding: 16px;
  border-radius: 14px;
  background: var(--purple-50);
  border: 1px solid var(--line);
}
.qb-preview {
  position: sticky;
  top: 20px;
}
.qb-preview-box {
  padding: 16px;
  border-radius: 14px;
  background: var(--purple-50);
  border: 1px solid var(--line);
}
.qb-locked-soft { transition: opacity 0.15s ease; }
@media (max-width: 900px) {
  .qb-preview { position: static !important; }
}
@media (max-width: 600px) {
  .qb { padding: 12px; }
  .qb-colors { grid-template-columns: 1fr; gap: 12px; }
  .Polaris-BlockStack {
    padding: 0 !important;
}
}
`;

const Ico = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

const ICONS = {
  palette: "M12 22a10 10 0 1 1 10-10c0 2.8-2.2 3.5-4 3.5h-2a2 2 0 0 0-1.5 3.3A2 2 0 0 1 12 22zM7.5 11h.01M10 7h.01M14.5 7h.01M17 11h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM9 12l2 2 4-4",
  code: "M16 18l6-6-6-6M8 6l-6 6 6 6",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};

  return (
    <Frame>
      {toastActive && actionData?.success && (
        <Toast
          content="Settings saved successfully!"
          onDismiss={() => setToastActive(false)}
        />
      )}

      <Page
        title="Volume discount colors"
        backAction={{
          content: "Settings",
          url: "/app/settings",
        }}
        primaryAction={{
          content: "Save settings",
          loading: isSaving,
          onAction: handleSave,
        }}
        secondaryActions={[
          { content: "Reset to defaults", onAction: handleReset },
        ]}
      >
        <style>{css}</style>
        <div className="qb">
          <Layout>
            <Layout.Section>
              <BlockStack gap="500">

                <div className="qb-section">
                  <Card>
                    <BlockStack gap="400">
                      <div className="qb-head">
                        <span className="qb-chip"><Ico d={ICONS.palette} /></span>
                        <Text variant="headingMd" as="h2">
                          Widget Colors
                        </Text>
                      </div>

                      <Divider />

                      <Text variant="bodySm" as="p" tone="subdued">
                        Customize colors to match your store theme. Changes apply to all Volume discount widgets.
                      </Text>

                      <div className="qb-colors">
                        <ColorInput
                          label="Primary / Radio Color"
                          value={form.primary_color}
                          onChange={updateColor("primary_color")}
                        />

                        <ColorInput
                          label="Selected Row Background"
                          value={form.selected_bg}
                          onChange={updateColor("selected_bg")}
                        />

                        <ColorInput
                          label="Savings Badge Background"
                          value={form.badge_bg}
                          onChange={updateColor("badge_bg")}
                        />

                        <ColorInput
                          label="Savings Badge Text"
                          value={form.badge_text}
                          onChange={updateColor("badge_text")}
                        />

                        <ColorInput
                          label="Text Color"
                          value={form.text_color}
                          onChange={updateColor("text_color")}
                        />

                        <ColorInput
                          label="Border Color"
                          value={form.border_color}
                          onChange={updateColor("border_color")}
                        />

                        <ColorInput
                          label="Original Price Color"
                          value={form.original_price_color}
                          onChange={updateColor("original_price_color")}
                        />
                      </div>

                      <Divider />
                    </BlockStack>
                  </Card>
                </div>

                <div className="qb-section">
                  <Card>
                    <BlockStack gap="400">
                      <InlineStack align="space-between" blockAlign="center">
                        <div className="qb-head">
                          <span className="qb-chip"><Ico d={ICONS.shield} /></span>
                          <Text variant="headingMd" as="h2">Branding</Text>
                        </div>
                        <Badge tone={isAdvanced ? "success" : "warning"}>
                          {isAdvanced ? "Advanced" : "Advanced plan"}
                        </Badge>
                      </InlineStack>
                      <Divider />

                      {!isAdvanced && (
                        <Banner tone="warning">
                          <Text as="p" variant="bodyMd">
                            Remove "Powered by Bundle kit &amp; Quantity Breaks" branding by upgrading
                            to Advanced or emailing{" "}
                            <strong>apps.kaswebtech@gmail.com</strong>.
                          </Text>
                        </Banner>
                      )}

                      <div className="qb-locked-soft" style={{ opacity: isAdvanced ? 1 : 0.5 }}>
                        <Checkbox
                          label="Remove 'Powered by Bundle kit & Quantity Breaks' branding"
                          checked={isAdvanced ? form.brandingRemoved : false}
                          disabled={!isAdvanced}
                          onChange={(val) =>
                            setForm((prev) => ({ ...prev, brandingRemoved: val }))
                          }
                          helpText="Hide the BundleKit branding text from your widget."
                        />
                      </div>

                      {!isAdvanced && (
                        <Button variant="primary" tone="success" fullWidth>
                          Upgrade to Remove Branding
                        </Button>
                      )}
                    </BlockStack>
                  </Card>
                </div>

                <div className="qb-section">
                  <Card>
                    <BlockStack gap="400">
                      <div className="qb-head">
                        <span className="qb-chip"><Ico d={ICONS.code} /></span>
                        <Text variant="headingMd" as="h2">Show it in your store</Text>
                      </div>
                      <Divider />
                      <Text variant="bodyMd" as="p">
                        Opens your theme editor with the widget already added. Move it below
                        the Add to cart button and press Save.
                      </Text>
                      <Button
                        url={themeWidget?.url ?? `https://${shop}/admin/themes/current/editor?template=product`}
                        target="_blank"
                        variant="primary"
                      >
                        Open Theme Editor →
                      </Button>
                    </BlockStack>
                  </Card>
                </div>

              </BlockStack>
            </Layout.Section>

            <Layout.Section variant="oneThird">
              <div className="qb-preview" style={{ position: "sticky", top: "20px" }}>
                <div className="qb-section">
                  <Card>
                    <BlockStack gap="400">
                      <div className="qb-head">
                        <span className="qb-chip"><Ico d={ICONS.eye} /></span>
                        <Text variant="headingMd" as="h2">Live Preview</Text>
                      </div>
                      <Divider />
                      <div className="qb-preview-box">
                        <LivePreview form={form} />
                      </div>
                      <Text variant="bodySm" as="p" tone="subdued" alignment="center">
                        Click rows to preview selection state
                      </Text>
                    </BlockStack>
                  </Card>
                </div>
              </div>
            </Layout.Section>
          </Layout>
        </div>
      </Page>
    </Frame>
  );

}

