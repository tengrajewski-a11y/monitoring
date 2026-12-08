import { redirect } from "next/navigation";

/** „Social” w nawigacji = lista wzmianek z mediów społecznościowych. */
export default function SocialPage() {
  redirect("/media?typ=SOCIAL");
}
