// A brand's logo or browser icon as an image file. Public (it is shown on the brand's sign-in page) and
// cached for good: pages ask for ?v=<version>, which changes whenever the image does.
import { withBrand, brandImage } from "@rakancode/core";
import { database } from "@/lib/db";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await ctx.params;
  if (kind !== "logo" && kind !== "favicon") return new Response("Not found", { status: 404 });
  const img = await withBrand(database(), {}, (tx) => brandImage(tx, id, kind));
  if (!img) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(img.bytes, {
    headers: {
      "content-type": img.type,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
}
