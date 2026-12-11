// v1's sales leads (sales_inquiry), shared by the API, the public HRGiga
// forms and Superadmin → Leads.

export const LEAD_TYPES = ["demo_request", "partnership"] as const;
export type LeadType = (typeof LEAD_TYPES)[number];

export const LEAD_STATUSES = ["new", "contacted", "qualified", "closed", "spam"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** v1's "How many employees do you have?". */
export const EMPLOYEE_BANDS = ["1 - 50", "51 - 150", "151 - 300", "300+"] as const;
export type EmployeeBand = (typeof EMPLOYEE_BANDS)[number];

/** v1's "How do you manage HR today?" and the HRGiga modules (stored in English, as v1 does). */
export const HR_METHODS = [
	"Spreadsheets / manual",
	"Another HR software",
	"Outsourced / external provider",
	"Internal HR built system",
	"Other",
] as const;
export const HR_MODULES = [
	"Attendance",
	"Leave",
	"Claims",
	"Payroll",
	"Timesheet",
	"Document Library",
	"Travel Request",
	"Employee Assets",
	"HR Inventory",
] as const;

export const PARTNERSHIP_TYPES = ["channel", "government", "others"] as const;
export type PartnershipType = (typeof PARTNERSHIP_TYPES)[number];
