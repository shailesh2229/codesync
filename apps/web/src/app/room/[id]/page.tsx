"use client";

import { useParams } from "next/navigation";
import { Workspace } from "@/components/room/workspace";
import { FullPageSpinner } from "@/components/app/spinner";
import { useRequireAuth } from "@/lib/use-require-auth";

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  const { user, loading } = useRequireAuth();
  if (loading || !user) return <FullPageSpinner label="Opening room" />;
  return <Workspace key={id} roomId={id} me={user} />;
}
