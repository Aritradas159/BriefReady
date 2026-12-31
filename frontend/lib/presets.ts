// AUTO-GENERATED from backend/app/checklists.py PRESETS by
// backend/scripts/export_presets_ts.py. Do not edit by hand: the text must
// match the backend character for character so the preset cache is hit.
import type { ProjectType } from "./types";

export interface Preset {
  id: string;
  label: string;
  project_type: ProjectType;
  text: string;
}

export const PRESETS: readonly Preset[] = [
  {
    "id": "official_anchor",
    "label": "Official Anchor",
    "project_type": "website",
    "text": "Build a modern website quickly"
  },
  {
    "id": "salon_booking",
    "label": "Salon Booking",
    "project_type": "website",
    "text": "Need a modern booking website for our salon ASAP with online payments and WhatsApp updates. Keep it simple."
  },
  {
    "id": "saas_automation",
    "label": "SaaS / Automation",
    "project_type": "automation",
    "text": "hey so our ops team is drowning. every time a new order comes in on Shopify someone copies it into the Google Sheet by hand, then pings the warehouse on Slack, and half the time something gets missed. can we automate this?? ideally fast and scalable, we do maybe 200-ish orders a day but black friday is way more. refunds should probably update the sheet too? not sure who would own this after, maybe Raj. budget TBD, need it before the holiday rush."
  },
  {
    "id": "clean_control",
    "label": "Clean Control",
    "project_type": "website",
    "text": "We need a 6-page marketing website for Harbor Dental Clinic: Home, About, Services, Team, Blog and Contact. Required features: a contact form that emails frontdesk@harbordental.example, an online appointment request form, and a WordPress CMS so our staff can edit pages and publish blog posts. Design and technical constraints: follow our existing brand guide (navy #1F3A5F, Lato font), meet WCAG 2.1 AA, support the latest two versions of Chrome, Safari, Firefox and Edge on desktop and mobile, and host on our existing SiteGround account. Our approved budget is USD 6,500, fixed price. The website must launch on 15 March 2027. Our marketing manager, Priya Shah, will supply all page copy, staff photos and logo files by 1 February 2027 and will give final approval."
  }
];
