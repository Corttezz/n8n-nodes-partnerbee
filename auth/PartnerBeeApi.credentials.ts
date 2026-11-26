import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

// Org API key (beeaff-...) with the REST scope, sent as Authorization like
// every other REST client (Zapier, Make). The test hits GET /api/me.
export class PartnerBeeApi implements ICredentialType {
	name = 'partnerBeeApi';

	displayName = 'PartnerBee API';

	icon: Icon = { light: 'file:../icons/partnerbee.svg', dark: 'file:../icons/partnerbee.dark.svg' };

	documentationUrl = 'https://dashboard.partnerbee.app';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'In PartnerBee, open Settings > API keys and create a key with the REST API scope (it starts with beeaff-)',
		},
		{
			displayName: 'API URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.partnerbee.app',
			description: 'Leave as is. Only change it to test against another PartnerBee environment.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '={{"Bearer " + $credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/me',
		},
	};
}
