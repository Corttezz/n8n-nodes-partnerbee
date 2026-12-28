import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	flattenMembership,
	getList,
	normalizeConversion,
	partnerBeeApiRequest,
} from './GenericFunctions';

// Programmatic style, like the FoxForm node: the list endpoints page by
// limit/offset and Create Conversion answers "ignored" without failing, which
// routing cannot describe.

type INodePropertyOption = { name: string; value: string };

const affiliateStatuses = [
	{ name: 'Approved', value: 'approved' },
	{ name: 'Pending', value: 'pending' },
	{ name: 'Rejected', value: 'rejected' },
	{ name: 'Removed', value: 'removed' },
	{ name: 'Suspended', value: 'suspended' },
];

const conversionStatuses = [
	{ name: 'Approved', value: 'approved' },
	{ name: 'Paid', value: 'paid' },
	{ name: 'Pending', value: 'pending' },
	{ name: 'Refunded', value: 'refunded' },
	{ name: 'Rejected', value: 'rejected' },
];

function listFilters(resource: string, statuses: INodePropertyOption[]): INodeProperties {
	return {
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: [resource], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Program ID',
				name: 'program_id',
				type: 'string',
				default: '',
				description: 'Only this program',
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Matches the affiliate name or email',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				options: statuses,
				default: '',
			},
		],
	};
}

function returnAllAndLimit(resource: string): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			displayOptions: { show: { resource: [resource], operation: ['getAll'] } },
			default: false,
			description: 'Whether to return all results or only up to a given limit',
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			displayOptions: { show: { resource: [resource], operation: ['getAll'], returnAll: [false] } },
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
		},
	];
}

export class PartnerBee implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'PartnerBee',
		name: 'partnerBee',
		icon: { light: 'file:../../icons/partnerbee.svg', dark: 'file:../../icons/partnerbee.dark.svg' },
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Add affiliates and record conversions in PartnerBee',
		defaults: { name: 'PartnerBee' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'partnerBeeApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Affiliate', value: 'affiliate' },
					{ name: 'Conversion', value: 'conversion' },
				],
				default: 'conversion',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['affiliate'] } },
				options: [
					{
						name: 'Add to Program',
						value: 'create',
						description: 'Add an affiliate to one of your programs, with their referral link',
						action: 'Add an affiliate to a program',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get many affiliates of your programs, newest first',
						action: 'Get many affiliates',
					},
				],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['conversion'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						description: 'Record a sale or renewal and credit the affiliate who referred it',
						action: 'Create a conversion',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get many conversions, newest first',
						action: 'Get many conversions',
					},
				],
				default: 'create',
			},

			// Affiliate › Add to Program
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['affiliate'], operation: ['create'] } },
			},
			{
				displayName: 'Program',
				name: 'program',
				type: 'string',
				required: true,
				default: '',
				description: 'The program slug or ID',
				displayOptions: { show: { resource: ['affiliate'], operation: ['create'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['affiliate'], operation: ['create'] } },
				options: [
					{ displayName: 'Name', name: 'name', type: 'string', default: '', description: 'Defaults to the email' },
					{
						displayName: 'PayPal Email',
						name: 'paypal_email',
						type: 'string',
						placeholder: 'name@email.com',
						default: '',
					},
					{
						displayName: 'Referral Code',
						name: 'slug',
						type: 'string',
						default: '',
						description:
							'Custom code for the referral link (a-z, 0-9, . _ -). Leave empty for a random one.',
					},
					{
						displayName: 'Send Invite',
						name: 'invite',
						type: 'boolean',
						default: false,
						description: 'Whether to email the affiliate their access when approved',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'Approved', value: 'approved' },
							{ name: 'Pending', value: 'pending' },
						],
						default: 'approved',
						description: 'Programs that auto-approve affiliates approve them anyway',
					},
				],
			},

			// Conversion › Create
			{
				displayName: 'Amount',
				name: 'amount',
				type: 'number',
				typeOptions: { numberPrecision: 2 },
				required: true,
				default: 0,
				description: 'The order amount',
				displayOptions: { show: { resource: ['conversion'], operation: ['create'] } },
			},
			{
				displayName: 'Attribute By',
				name: 'attributeBy',
				type: 'options',
				options: [
					{ name: 'Click ID', value: 'click_id' },
					{ name: 'Referral Code / Cookie', value: 'cookie_id', description: 'The ref code or the PartnerBee cookie of the visit' },
					{ name: 'Customer ID', value: 'customer_id', description: 'Renewals of a tracked customer go to the same affiliate' },
				],
				required: true,
				default: 'cookie_id',
				displayOptions: { show: { resource: ['conversion'], operation: ['create'] } },
			},
			{
				displayName: 'Value',
				name: 'attributeValue',
				type: 'string',
				required: true,
				default: '',
				description: 'The click ID, referral code / cookie or your customer ID',
				displayOptions: { show: { resource: ['conversion'], operation: ['create'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['conversion'], operation: ['create'] } },
				options: [
					{ displayName: 'Coupon', name: 'coupon', type: 'string', default: '' },
					{
						displayName: 'Currency',
						name: 'currency',
						type: 'string',
						default: '',
						description: 'Defaults to the program currency',
					},
					{
						displayName: 'Customer',
						name: 'customer',
						type: 'string',
						default: '',
						description: 'Name or email shown on the conversion',
					},
					{
						displayName: 'External ID',
						name: 'external_id',
						type: 'string',
						default: '',
						description:
							'Your order or charge ID. Recommended: the same ID is only recorded once.',
					},
				],
			},

			// Get Many
			...returnAllAndLimit('affiliate'),
			listFilters('affiliate', affiliateStatuses),
			...returnAllAndLimit('conversion'),
			listFilters('conversion', conversionStatuses),
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let result: IDataObject | IDataObject[];

				if (operation === 'getAll') {
					const limit = this.getNodeParameter('returnAll', i)
						? Infinity
						: (this.getNodeParameter('limit', i) as number);
					const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
					if (resource === 'affiliate') {
						const rows = await getList.call(this, '/api/affiliates', { ...filters, order_by: 'applied_at', order: 'desc' }, limit);
						result = rows.map(flattenMembership).filter((r): r is IDataObject => r !== null);
					} else {
						const rows = await getList.call(this, '/api/conversions', { ...filters, order_by: 'created_at', order: 'desc' }, limit);
						result = rows.map(normalizeConversion);
					}
				} else if (resource === 'affiliate' && operation === 'create') {
					const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					const res = await partnerBeeApiRequest.call(this, 'POST', '/api/affiliates', {}, {
						email: this.getNodeParameter('email', i) as string,
						program: this.getNodeParameter('program', i) as string,
						name: extra.name,
						slug: extra.slug,
						status: extra.status,
						paypal_email: extra.paypal_email,
						invite: extra.invite === true ? true : undefined,
					});
					const a = (res.data as IDataObject) || {};
					result = { id: a.affiliate_id, ...a };
				} else if (resource === 'conversion' && operation === 'create') {
					const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					const by = this.getNodeParameter('attributeBy', i) as string;
					const res = await partnerBeeApiRequest.call(this, 'POST', '/api/conversions', {}, {
						amount: Number(this.getNodeParameter('amount', i)),
						[by]: this.getNodeParameter('attributeValue', i) as string,
						external_id: extra.external_id,
						customer: extra.customer,
						currency: extra.currency,
						coupon: extra.coupon,
					});
					// A customer past the commission window, or removed from the
					// affiliate, records nothing: say so instead of failing.
					if (res.ignored) {
						result = { id: null, ignored: res.ignored };
					} else {
						result = { ...normalizeConversion((res.data as IDataObject) || {}), deduped: !!res.deduped };
					}
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown operation: ${resource}.${operation}`, {
						itemIndex: i,
					});
				}

				const executionData = this.helpers.constructExecutionMetaData(
					this.helpers.returnJsonArray(result),
					{ itemData: { item: i } },
				);
				returnData.push(...executionData);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
