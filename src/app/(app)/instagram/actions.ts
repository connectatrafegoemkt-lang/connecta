"use server";

import { revalidatePath } from "next/cache";
import { getTenantContext, requirePerm } from "@/server/context";
import { parseOrThrow, pick, toActionError, type ActionState } from "@/server/forms";
import { instagramSendSchema } from "@/server/validation";
import { disconnectInstagram, sendInstagramMessage } from "@/server/instagram";

export async function sendInstagramAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await getTenantContext();
    requirePerm(ctx, "whatsapp.enviar");
    const { contact_id, body } = parseOrThrow(instagramSendSchema, pick(fd, ["contact_id", "body"]));
    await sendInstagramMessage(ctx, contact_id, body);
    revalidatePath("/instagram");
    return { ok: true };
  } catch (e) {
    return toActionError(e);
  }
}

export async function disconnectInstagramAction(): Promise<ActionState> {
  try {
    const ctx = await getTenantContext();
    requirePerm(ctx, "whatsapp.conectar");
    await disconnectInstagram(ctx);
    revalidatePath("/instagram");
    return { ok: true, message: "Instagram desconectado." };
  } catch (e) {
    return toActionError(e);
  }
}
