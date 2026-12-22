// Uploads an image the merchant picked in the admin to Shopify Files and
// returns its CDN URL. Needs the `write_files` scope.

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function uploadImageToShopify(admin: any, file: File): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) throw new Error("Please upload a PNG, JPG, GIF or WEBP image.");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Image must be 5 MB or smaller.");

  // 1. Ask Shopify where to upload the file.
  const stagedRes = await admin.graphql(
    `#graphql
    mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        input: [
          {
            resource: "IMAGE",
            filename: file.name || "bundle-image",
            mimeType: file.type,
            fileSize: String(file.size),
            httpMethod: "POST",
          },
        ],
      },
    },
  );
  const staged = (await stagedRes.json()).data?.stagedUploadsCreate;
  const target = staged?.stagedTargets?.[0];
  if (!target || staged.userErrors?.length) {
    throw new Error(staged?.userErrors?.[0]?.message || "Could not start the upload.");
  }

  // 2. Upload the bytes to the staged target.
  const form = new FormData();
  for (const p of target.parameters) form.append(p.name, p.value);
  form.append("file", file);
  const uploadRes = await fetch(target.url, { method: "POST", body: form });
  if (!uploadRes.ok) throw new Error(`Upload failed (HTTP ${uploadRes.status}).`);

  // 3. Turn the upload into a Shopify file.
  const createRes = await admin.graphql(
    `#graphql
    mutation fileCreate($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files { id }
        userErrors { field message }
      }
    }`,
    { variables: { files: [{ originalSource: target.resourceUrl, contentType: "IMAGE" }] } },
  );
  const created = (await createRes.json()).data?.fileCreate;
  const fileId = created?.files?.[0]?.id;
  if (!fileId || created.userErrors?.length) {
    throw new Error(created?.userErrors?.[0]?.message || "Could not save the image.");
  }

  // 4. Files are processed asynchronously — wait until the image URL exists.
  for (let attempt = 0; attempt < 15; attempt++) {
    const res = await admin.graphql(
      `#graphql
      query fileStatus($id: ID!) {
        node(id: $id) {
          ... on MediaImage { fileStatus image { url } }
        }
      }`,
      { variables: { id: fileId } },
    );
    const node = (await res.json()).data?.node;
    if (node?.fileStatus === "FAILED") throw new Error("Shopify couldn't process this image.");
    if (node?.fileStatus === "READY" && node.image?.url) return node.image.url;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("The image is still processing. Please try again in a moment.");
}
