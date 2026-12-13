import { redirect } from "next/navigation";
import { getSession } from "@/server/gateway/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  redirect((await getSession()) ? "/app" : "/login");
}
