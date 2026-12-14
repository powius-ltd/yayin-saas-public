import { ProfileFlow } from "@/components/profile/ProfileFlow";
import { loadProfileView } from "@/lib/profile/read";
import { createClient } from "@/lib/supabase/server";
import "@/styles/profile.css";

export default async function StartPage() {
  const view = await loadProfileView(await createClient());
  return <ProfileFlow view={view} />;
}
