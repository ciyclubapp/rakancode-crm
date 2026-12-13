import { notFound } from "next/navigation";
import { requireContext } from "./context";

/** The signed-in Master Admin, or a plain "not found" for everyone else (the console's existence isn't revealed). */
export async function requireMaster() {
  const c = await requireContext();
  if (!c.isMaster) notFound();
  return c;
}
