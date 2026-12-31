from dataclasses import dataclass

from app.schemas import Category, Priority, ProjectType


@dataclass(frozen=True)
class ChecklistItem:
    key: str
    category: Category
    label: str
    priority: Priority
    question_template: str
    description: str


CHECKLISTS: dict[ProjectType, tuple[ChecklistItem, ...]] = {
    "website": (
        ChecklistItem(
            key="primary_deliverable",
            category="deliverable",
            label="Primary deliverable",
            priority="High",
            question_template="What exact type of website and core pages should be delivered?",
            description="Named deliverable (e.g., website or booking website); mark Confirmed when named even if page count is unspecified.",
        ),
        ChecklistItem(
            key="core_features",
            category="feature",
            label="Core features",
            priority="High",
            question_template="Which specific features or integrations (e.g., CMS, contact form, booking, payments) are required?",
            description="Concrete interactive features, CMS, forms, or integrations.",
        ),
        ChecklistItem(
            key="design_constraints",
            category="constraint",
            label="Design & technical constraints",
            priority="Medium",
            question_template="Do you have existing brand guidelines, device/browser targets, or hosting/tech-stack constraints?",
            description="Brand guidelines, accessibility, performance targets, or tech stack.",
        ),
        ChecklistItem(
            key="budget",
            category="constraint",
            label="Budget",
            priority="High",
            question_template="What is your concrete budget range for this website project?",
            description="Confirmed monetary budget or ceiling.",
        ),
        ChecklistItem(
            key="launch_date",
            category="date",
            label="Target launch date",
            priority="High",
            question_template="What exact calendar date do you need the website launched by?",
            description="Specific launch date or milestone deadline.",
        ),
        ChecklistItem(
            key="content_owner",
            category="responsibility",
            label="Content & copy ownership",
            priority="Medium",
            question_template="Who will provide the final copy, images, and brand assets before development?",
            description="Who supplies copy, photography, logos, and approvals.",
        ),
    ),
    "web_app": (
        ChecklistItem(
            key="primary_deliverable",
            category="deliverable",
            label="Primary deliverable",
            priority="High",
            question_template="What exact web application modules and user roles are included in the first release?",
            description="Scope of MVP or full web app deliverables and target user roles.",
        ),
        ChecklistItem(
            key="core_features",
            category="feature",
            label="Core features & workflows",
            priority="High",
            question_template="Which core workflows, data views, or user actions must work in version one?",
            description="Primary user journeys, CRUD actions, dashboards, or notifications.",
        ),
        ChecklistItem(
            key="auth_and_security",
            category="feature",
            label="Authentication & permissions",
            priority="High",
            question_template="How should users sign in and what permission levels or roles are needed?",
            description="Login method (email/SSO/OAuth), roles, and access control rules.",
        ),
        ChecklistItem(
            key="integrations",
            category="constraint",
            label="Integrations & tech constraints",
            priority="Medium",
            question_template="Which external APIs, databases, or existing systems must the web app connect to or avoid?",
            description="Required third-party integrations, hosting, or stack constraints.",
        ),
        ChecklistItem(
            key="budget",
            category="constraint",
            label="Budget",
            priority="High",
            question_template="What is your approved budget range for building this web application?",
            description="Confirmed monetary budget or ceiling.",
        ),
        ChecklistItem(
            key="launch_date",
            category="date",
            label="Target launch date",
            priority="High",
            question_template="What specific date or milestone schedule do you need for beta and launch?",
            description="Specific MVP, beta, or production launch date.",
        ),
        ChecklistItem(
            key="client_responsibilities",
            category="responsibility",
            label="Client responsibilities",
            priority="Medium",
            question_template="Who on your team will own API credentials, sample data, UAT testing, and final sign-off?",
            description="Ownership of accounts, data, testing, and approvals.",
        ),
    ),
    "automation": (
        ChecklistItem(
            key="primary_deliverable",
            category="deliverable",
            label="Automation deliverable",
            priority="High",
            question_template="Which exact end-to-end workflow or process should this automation replace?",
            description="Specific automated workflow or pipeline to build.",
        ),
        ChecklistItem(
            key="trigger_and_actions",
            category="feature",
            label="Triggers & actions",
            priority="High",
            question_template="What event or schedule triggers the automation and what exact outputs/actions should happen?",
            description="Trigger conditions, transformations, routing, and destination actions.",
        ),
        ChecklistItem(
            key="error_handling",
            category="feature",
            label="Error handling & monitoring",
            priority="Medium",
            question_template="How should failed runs, retries, duplicates, or alerts be handled?",
            description="Retry behavior, alerting channel, logging, and manual override rules.",
        ),
        ChecklistItem(
            key="systems_and_constraints",
            category="constraint",
            label="Systems, volume & constraints",
            priority="High",
            question_template="Which exact tools/APIs are involved, what is the expected volume, and are there security/compliance limits?",
            description="Source/target tools, run volume, rate limits, and compliance rules.",
        ),
        ChecklistItem(
            key="budget",
            category="constraint",
            label="Budget",
            priority="High",
            question_template="What is your concrete budget for building and maintaining this automation?",
            description="Confirmed monetary budget or ceiling.",
        ),
        ChecklistItem(
            key="launch_date",
            category="date",
            label="Target go-live date",
            priority="High",
            question_template="What exact date do you need this automation running in production?",
            description="Specific go-live date or cutover deadline.",
        ),
        ChecklistItem(
            key="access_owner",
            category="responsibility",
            label="Access & maintenance owner",
            priority="Medium",
            question_template="Who will provide system credentials/test data and maintain the workflow after handoff?",
            description="Owner for API access, credentials, testing, and ongoing support.",
        ),
    ),
}

PRESETS: tuple[dict[str, str], ...] = (
    {
        "id": "official_anchor",
        "label": "Official Anchor",
        "project_type": "website",
        "text": "Build a modern website quickly",
    },
    {
        "id": "salon_booking",
        "label": "Salon Booking",
        "project_type": "website",
        "text": (
            "Need a modern booking website for our salon ASAP with online payments "
            "and WhatsApp updates. Keep it simple."
        ),
    },
    {
        "id": "saas_automation",
        "label": "SaaS / Automation",
        "project_type": "automation",
        "text": (
            "hey so our ops team is drowning. every time a new order comes in on Shopify "
            "someone copies it into the Google Sheet by hand, then pings the warehouse on "
            "Slack, and half the time something gets missed. can we automate this?? ideally "
            "fast and scalable, we do maybe 200-ish orders a day but black friday is way "
            "more. refunds should probably update the sheet too? not sure who would own "
            "this after, maybe Raj. budget TBD, need it before the holiday rush."
        ),
    },
    {
        "id": "clean_control",
        "label": "Clean Control",
        "project_type": "website",
        "text": (
            "We need a 6-page marketing website for Harbor Dental Clinic: Home, About, "
            "Services, Team, Blog and Contact. Required features: a contact form that emails "
            "frontdesk@harbordental.example, an online appointment request form, and a "
            "WordPress CMS so our staff can edit pages and publish blog posts. Design and "
            "technical constraints: follow our existing brand guide (navy #1F3A5F, Lato font), "
            "meet WCAG 2.1 AA, support the latest two versions of Chrome, Safari, Firefox and "
            "Edge on desktop and mobile, and host on our existing SiteGround account. Our "
            "approved budget is USD 6,500, fixed price. The website must launch on 15 March "
            "2027. Our marketing manager, Priya Shah, will supply all page copy, staff photos "
            "and logo files by 1 February 2027 and will give final approval."
        ),
    },
)


def get_checklist(project_type: ProjectType) -> tuple[ChecklistItem, ...]:
    return CHECKLISTS[project_type]


def get_checklist_map(project_type: ProjectType) -> dict[str, ChecklistItem]:
    return {item.key: item for item in CHECKLISTS[project_type]}


def format_checklist_for_prompt(project_type: ProjectType) -> str:
    lines = [
        f"- {item.key} (category={item.category}, label=\"{item.label}\"): {item.description}"
        for item in CHECKLISTS[project_type]
    ]
    return "\n".join(lines)
