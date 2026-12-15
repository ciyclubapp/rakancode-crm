"use server";
import { revalidatePath } from "next/cache";
import { copyTheWinner, LeagueError, MikaUnavailable, AiError, type LeagueDays } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext, ReadOnlyBrand } from "@/lib/context";
import { mikaAi, MIKA_NOT_READY } from "@/lib/ai";

/** "Copy the winner": Mika reads the top branches' chats and writes coaching for the others. */
export async function copyTheWinnerAction(country: string, days: number): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const ai = mikaAi();
  if (!ai) return { ok: false, message: MIKA_NOT_READY };
  const d = ([7, 30, 90].includes(days) ? days : 30) as LeagueDays;
  try {
    await copyTheWinner(database(), c.access, c.allCountries, ai, String(country).slice(0, 3), d);
  } catch (e) {
    if (e instanceof LeagueError || e instanceof MikaUnavailable) return { ok: false, message: e.message };
    if (e instanceof AiError) return { ok: false, message: "Mika couldn't be reached. Please try again." };
    throw e;
  }
  revalidatePath("/league");
  return { ok: true };
}
