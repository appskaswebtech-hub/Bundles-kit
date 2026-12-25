import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// "hidden" closes the whole guide and "show" opens it again; the others tick one step.
const SETUP_STEP_KEYS = ["theme", "store", "hidden", "show"];

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const requested = String(formData.get("stepKey"));
  if (!SETUP_STEP_KEYS.includes(requested)) return json({ error: "Unknown step" }, { status: 400 });
  const isCompleted = requested !== "show";
  const stepKey = isCompleted ? requested : "hidden";
  const completedAt = isCompleted ? new Date() : null;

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
    update: { isCompleted, completedAt },
    create: {
      shopId: sessionRecord.shop,
      stepKey,
      isCompleted,
      completedAt,
    },
  });

  return json({ success: true });
};

