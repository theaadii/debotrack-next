import { redirect } from "next/navigation";

/** Import opens as a popup over the learners list; old links and bookmarks land there. */
export default function ImportLearnersPage() {
  redirect("/learners?import=1");
}
