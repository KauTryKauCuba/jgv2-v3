const DISPOSABLE_EMAIL_DOMAINS = new Set([
	"10minutemail.com",
	"10minutemail.net",
	"20minutemail.com",
	"33mail.com",
	"anonbox.net",
	"burnermail.io",
	"discard.email",
	"discardmail.com",
	"discardmail.de",
	"dispostable.com",
	"dropmail.me",
	"emailondeck.com",
	"emailtemporario.com.br",
	"fakeinbox.com",
	"getairmail.com",
	"getnada.com",
	"gettempmail.com",
	"guerrillamail.biz",
	"guerrillamail.com",
	"guerrillamail.de",
	"guerrillamail.net",
	"guerrillamail.org",
	"guerrillamailblock.com",
	"harakirimail.com",
	"inboxkitten.com",
	"mail-temp.com",
	"mail.tm",
	"mailcatch.com",
	"maildrop.cc",
	"mailinator.com",
	"mailinator.net",
	"mailinator.org",
	"mailinator2.com",
	"mailnesia.com",
	"mailpoof.com",
	"mailtemp.net",
	"mailtemporaire.com",
	"mailtemporaire.fr",
	"mintemail.com",
	"mohmal.com",
	"mytemp.email",
	"sharklasers.com",
	"spamgourmet.com",
	"temp-mail.io",
	"temp-mail.org",
	"tempail.com",
	"tempmail.com",
	"tempmail.net",
	"tempmailo.com",
	"tempmailaddress.com",
	"tempr.email",
	"throwaway.email",
	"tmpmail.net",
	"tmpmail.org",
	"trashmail.com",
	"trashmail.me",
	"trashmail.net",
	"yopmail.com",
	"yopmail.fr",
	"yopmail.net",
]);

export const DISPOSABLE_EMAIL_MESSAGE =
	"Temporary or disposable email addresses are not allowed. Please use a permanent email.";

function getEmailDomain(email: string): string {
	const atIndex = email.lastIndexOf("@");
	if (atIndex === -1) return "";
	return email.slice(atIndex + 1).trim().toLowerCase();
}

export function isDisposableEmail(email: string): boolean {
	const domain = getEmailDomain(email);
	if (!domain) return false;

	if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;

	for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
		if (domain.endsWith(`.${blocked}`)) return true;
	}

	return false;
}
