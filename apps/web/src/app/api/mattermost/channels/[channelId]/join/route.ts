import { NextResponse } from "next/server";
import {
  chatBanResponse,
  getMattermostTokenFromCookies,
  handleMattermostError,
  mmUserFetch
} from "@/server/mattermost";

interface MattermostUser {
  id: string;
  username: string;
}

interface MattermostChannel {
  type: string;
}

export async function POST(_: Request, { params }: { params: Promise<{ channelId?: string }> }) {
  const token = await getMattermostTokenFromCookies();
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { channelId } = await params;
  if (!channelId) {
    return NextResponse.json({ error: "channelId missing" }, { status: 400 });
  }

  try {
    // A direct or group conversation has fixed members, so nobody can join it.
    const channel = await mmUserFetch<MattermostChannel>(`/channels/${encodeURIComponent(channelId)}`, token);
    if (channel.type === "D" || channel.type === "G") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }

    const currentUser = await mmUserFetch<MattermostUser>(`/users/me`, token);
    const banned = chatBanResponse(currentUser);
    if (banned) return banned;

    await mmUserFetch(`/channels/${encodeURIComponent(channelId)}/members`, token, {
      method: "POST",
      body: JSON.stringify({ channel_id: channelId, user_id: currentUser.id })
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleMattermostError(error);
  }
}
