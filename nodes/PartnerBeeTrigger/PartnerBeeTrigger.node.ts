import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { flattenMembership, normalizeConversion, partnerBeeApiRequest } from '../PartnerBee/GenericFunctions';

// Same model as the Zapier triggers: newest first, and the ids already seen
// kept so each item fires once. Affiliates are memberships (program +
// affiliate); conversions go by created_at, so one imported with an old
// occurred_at still fires.
const SEEN_MAX = 500;
const PAGE = 100;

export class PartnerBeeTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'PartnerBee Trigger',
		name: 'partnerBeeTrigger',
		icon: { light: 'file:../../icons/partnerbee.svg', dark: 'file:../../icons/partnerbee.dark.svg' },
		group: ['trigger'],
		version: [1],
		subtitle: '={{$parameter["event"] === "affiliate" ? "New affiliate" : "New conversion"}}',
		description: 'Starts the workflow when an affiliate joins a program or a conversion is recorded',
		defaults: { name: 'PartnerBee Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'partnerBeeApi', required: true }],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				options: [
					{
						name: 'New Affiliate',
						value: 'affiliate',
						description: 'An affiliate joins or applies to one of your programs',
					},
					{
						name: 'New Conversion',
						value: 'conversion',
						description: 'A sale or renewal is attributed to an affiliate',
					},
				],
				default: 'conversion',
			},
			{
				displayName: 'Additional Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Program ID',
						name: 'programId',
						type: 'string',
						default: '',
						description: 'Only this program. Leave empty for all.',
					},
				],
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as string;
		const options = this.getNodeParameter('options', {}) as { programId?: string };
		const programId = (options.programId || '').trim();
		const state = this.getWorkflowStaticData('node') as { key?: string; seen?: string[] };
		const key = `${event}:${programId}`;

		let items: IDataObject[];
		if (event === 'affiliate') {
			const res = await partnerBeeApiRequest.call(this, 'GET', '/api/affiliates', {
				limit: PAGE,
				order_by: 'applied_at',
				order: 'desc',
				program_id: programId,
			});
			items = ((res.data as IDataObject[]) || [])
				.map(flattenMembership)
				.filter((r): r is IDataObject => r !== null);
		} else {
			const res = await partnerBeeApiRequest.call(this, 'GET', '/api/conversions', {
				limit: PAGE,
				order_by: 'created_at',
				order: 'desc',
				program_id: programId,
			});
			items = ((res.data as IDataObject[]) || []).map(normalizeConversion);
		}

		// "Fetch test event": the latest item, without touching the state.
		if (this.getMode() === 'manual') {
			return items.length ? [this.helpers.returnJsonArray(items[0])] : null;
		}

		// First poll (or another event or program chosen): record a baseline, fire nothing.
		if (!state.seen || state.key !== key) {
			state.key = key;
			state.seen = items.map((r) => r.id as string).slice(0, SEEN_MAX);
			return null;
		}

		const seen = new Set(state.seen);
		const fresh = items.filter((r) => !seen.has(r.id as string));
		if (!fresh.length) return null;
		state.seen = [...fresh.map((r) => r.id as string), ...state.seen].slice(0, SEEN_MAX);

		// Oldest first, the order they came in.
		return [this.helpers.returnJsonArray(fresh.reverse())];
	}
}
