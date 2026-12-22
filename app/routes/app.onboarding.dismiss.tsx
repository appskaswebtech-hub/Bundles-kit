import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const stepKey = formData.get("stepKey") as string;

  // Session table se shop verify karo
  const sessionRecord = await db.session.findFirst({
    where: { shop: session.shop },
  });

  if (!sessionRecord) {
    console.log("ERROR: No session record found for shop:", session.shop);
    return json({ error: "Session not found" }, { status: 404 });
  }

  await db.onboardingStep.upsert({
    where: {
      shopId_stepKey: { shopId: sessionRecord.shop, stepKey },
    },
    update: { isCompleted: true, completedAt: new Date() },
    create: {
      shopId: sessionRecord.shop,
      stepKey,
      isCompleted: true,
      completedAt: new Date(),
    },
  });

  return json({ success: true });
};

