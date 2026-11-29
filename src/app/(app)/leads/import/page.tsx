import { redirect } from "next/navigation";

/** Import opens as a popup over the leads list; old links and bookmarks land there. */
export default function ImportLeadsPage() {
  redirect("/leads?import=1");
}
