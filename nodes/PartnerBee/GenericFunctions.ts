import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	IPollFunctions,
} from 'n8n-workflow';

// The PartnerBee REST API (/api/*), the same one merchants, Zapier and Make
// call with an org API key. Mirrors integrations/zapier/lib/api.js.

type PartnerBeeContext = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

const PROD_API = 'https://api.partnerbee.app';

// The API caps a page at 100 (helpers/pagination.ts).
const MAX_PAGE = 100;

export async function partnerBeeApiRequest(
	this: PartnerBeeContext,
	method: IHttpRequestMethods,
	path: string,
	qs: IDataObject = {},
	body?: IDataObject,
): Promise<IDataObject> {
	const credentials = await this.getCredentials('partnerBeeApi');
	const baseURL = String(credentials.baseUrl || PROD_API).replace(/\/+$/, '');
	return (await this.helpers.httpRequestWithAuthentication.call(this, 'partnerBeeApi', {
		method,
		baseURL,
		url: path,
		qs: compact(qs),
		...(body ? { body: compact(body) } : {}),
		json: true,
	})) as IDataObject;
}

// Every page of a list endpoint ({ data, pagination: { total } }), up to `limit` items.
export async function getList(
	this: PartnerBeeContext,
	path: string,
	qs: IDataObject,
	limit = Infinity,
): Promise<IDataObject[]> {
	const out: IDataObject[] = [];
	const pageSize = Math.min(MAX_PAGE, limit);
	for (let offset = 0; out.length < limit; offset += pageSize) {
		const res = await partnerBeeApiRequest.call(this, 'GET', path, { ...qs, limit: pageSize, offset });
		const items = (res.data as IDataObject[]) || [];
		out.push(...items);
		if (items.length < pageSize) break;
	}
	return out.slice(0, limit);
}

// Optional fields left empty are not sent.
export function compact(obj: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') out[k] = v;
	return out;
}

// One affiliate can join several programs, so a membership (program +
// affiliate) is what the trigger and the list return, with a stable id.
export function flattenMembership(r: IDataObject): IDataObject | null {
	const program = r.program as IDataObject | null;
	const affiliate = r.affiliate as IDataObject | null;
	if (!program || !affiliate) return null;
	return {
		id: `${program.id as string}:${affiliate.id as string}`,
		status: r.status,
		program_id: program.id,
		program_title: program.title,
		affiliate_id: affiliate.id,
		name: affiliate.name,
		email: affiliate.email,
		paypal_email: affiliate.paypal_email,
	};
}

// Amounts come as DECIMAL strings; workflows want numbers.
export function normalizeConversion(c: IDataObject): IDataObject {
	return {
		...c,
		order_amount: c.order_amount == null ? null : Number(c.order_amount),
		commission_amount: c.commission_amount == null ? null : Number(c.commission_amount),
	};
}
