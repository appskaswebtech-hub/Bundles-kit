import type { MetaFunction } from "@remix-run/node";

// Public page: https://<app-url>/privacy-policy
// Keep this route outside "app.*" and do NOT call authenticate.admin() here,
// so it opens without a Shopify login (required for the App Store listing).

const CONTACT_EMAIL = "info@kaswebtechsolutions.com";
const LAST_UPDATED = "December 22, 2026";

export const meta: MetaFunction = () => [
  { title: "Privacy Policy | BUNDLE KIT" },
  {
    name: "description",
    content:
      "How the BUNDLE KIT Shopify app collects, uses, shares and deletes data.",
  },
];

const css = `
  body { margin: 0; background: #f6f6f7; }
  .pp { box-sizing: border-box; max-width: 800px; margin: 40px auto; padding: 40px;
    background: #fff; border: 1px solid #e3e3e3; border-radius: 12px; color: #303030;
    font-family: Inter, -apple-system, "Segoe UI", sans-serif; font-size: 16px;
    line-height: 1.65; overflow-wrap: break-word; }
  .pp h1 { margin: 0 0 4px; font-size: 32px; line-height: 1.2; color: #1a1a1a; }
  .pp h2 { margin: 32px 0 8px; font-size: 20px; line-height: 1.3; color: #1a1a1a; }
  .pp p { margin: 0 0 12px; }
  .pp ul { margin: 0 0 12px; padding-left: 22px; }
  .pp li { margin-bottom: 6px; }
  .pp a { color: #005bd3; }
  .pp .pp-date { color: #616161; font-size: 14px; margin-bottom: 24px; }
  @media (max-width: 640px) {
    .pp { margin: 0; padding: 24px 18px; border: 0; border-radius: 0; }
    .pp h1 { font-size: 26px; }
  }
`;

export default function PrivacyPolicy() {
  const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

  return (
    <main className="pp" lang="en">
      <style dangerouslySetInnerHTML={{ __html: css }} />

      <h1>Privacy Policy</h1>
      <p className="pp-date">BUNDLE KIT · Last updated: {LAST_UPDATED}</p>

      <p>
        BUNDLE KIT (the &ldquo;App&rdquo;) is a Shopify app provided by KAS
        Webtech Solutions (&ldquo;we&rdquo;, &ldquo;us&rdquo;). It lets
        merchants create product bundles, quantity breaks and volume discounts.
        This policy explains what data the App handles when a merchant installs
        it, and when customers shop in a store that uses it.
      </p>

      <h2>1. Information we collect from merchants</h2>
      <ul>
        <li>
          <strong>Store and account details:</strong> your store domain, the
          permissions you granted and the access token Shopify issues to the
          App. Shopify may also provide the name, email address and language of
          the staff member using the App.
        </li>
        <li>
          <strong>App content:</strong> the bundles, discounts, texts, colors
          and settings you create, details of the products you select (such as
          title, image and price), and images you upload, which are stored in
          your Shopify Files.
        </li>
        <li>
          <strong>Plan details:</strong> your plan, subscription ID and status.
          Shopify handles all payments. We never receive your card details.
        </li>
        <li>
          <strong>Subscription app key:</strong> if you connect our separate
          subscription app, the API key you enter.
        </li>
      </ul>

      <h2>2. Order information</h2>
      <p>
        Order analytics is optional. We save order data only if you turn on data
        collection in the App&rsquo;s Analytics page. We then save:
      </p>
      <ul>
        <li>order ID and number, dates, currency, and payment and fulfillment status;</li>
        <li>order totals, discounts, tax and shipping amounts;</li>
        <li>
          the products, SKUs, quantities and prices in the order, and the bundle
          they belong to.
        </li>
      </ul>

      <h2>3. Your customers&rsquo; information</h2>
      <p>
        We do not save customer names, email addresses, phone numbers, postal
        addresses or payment details in the App&rsquo;s database. Shopify&rsquo;s
        order notifications can contain these details. The App reads them only
        to process the order information listed above.
      </p>
      <p>
        When a customer makes a privacy request, Shopify sends us a notice that
        can include their email address and phone number. This notice may be
        recorded in our server logs.
      </p>
      <p>
        On your storefront, the App does not set its own cookies or use tracking
        or advertising tools. When a customer adds a bundle to their cart, the
        App attaches a bundle reference to the cart items so the correct
        discount can be applied.
      </p>

      <h2>4. How we use information</h2>
      <ul>
        <li>to show bundles on your storefront and apply their discounts;</li>
        <li>to manage your plan and its limits;</li>
        <li>to show you bundle sales reports, if you turn analytics on;</li>
        <li>to provide support, fix problems and keep the App secure;</li>
        <li>to meet our legal obligations and Shopify&rsquo;s requirements.</li>
      </ul>
      <p>
        We do not sell personal information or use it for advertising.
      </p>

      <h2>5. Who we share information with</h2>
      <ul>
        <li>
          <strong>Shopify</strong>, which the App runs on. See the{" "}
          <a href="https://www.shopify.com/legal/privacy">Shopify Privacy Policy</a>.
        </li>
        <li>
          <strong>Hosting providers</strong> that run our servers and database.
        </li>
        <li>
          <strong>Authorities</strong>, when the law requires it.
        </li>
      </ul>
      <p>
        These parties may process information in countries other than yours.
      </p>

      <h2>6. How long we keep information</h2>
      <p>
        We keep information while the App is installed. When you uninstall it,
        we automatically delete your access token, plan record, widget settings
        and saved order data. Some bundle configuration and app preferences may
        remain afterwards. You can ask us to delete anything that remains, and
        we will do so within 30 days, unless the law requires us to keep it.
      </p>
      <p>
        If an order is deleted in Shopify, we delete our saved copy of it too.
      </p>

      <h2>7. Security</h2>
      <p>
        Data sent between your browser, Shopify and the App is encrypted using
        HTTPS, and we verify that notifications really come from Shopify. No
        system is completely secure, so we cannot guarantee absolute security.
      </p>

      <h2>8. Your rights</h2>
      <p>
        Depending on where you live, you may have the right to access, correct,
        delete or receive a copy of your personal information, or to object to
        or restrict its use. Merchants can email us at {email}. Customers of a
        store that uses the App should contact that store first, and we will
        help the merchant respond. You may also complain to your local data
        protection authority.
      </p>

      <h2>9. Children</h2>
      <p>
        The App is made for businesses. We do not knowingly collect personal
        information from children.
      </p>

      <h2>10. Changes to this policy</h2>
      <p>
        We may update this policy from time to time. The latest version will
        always be on this page, with the date it was last updated.
      </p>

      <h2>11. Contact us</h2>
      <p>
        KAS Webtech Solutions
        <br />
        Email: {email}
        <br />
        Website:{" "}
        <a href="https://kaswebtechsolutions.com">kaswebtechsolutions.com</a>
      </p>
    </main>
  );
}
