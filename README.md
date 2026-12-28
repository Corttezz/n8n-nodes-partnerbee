# @mamutetech/n8n-nodes-partnerbee

n8n community nodes for [PartnerBee](https://partnerbee.app): affiliate and referral programs.

## Nodes

**PartnerBee Trigger** (polling)
- New Affiliate: an affiliate joins or applies to one of your programs (one item per program membership).
- New Conversion: a sale or renewal is attributed to an affiliate.

The first poll only records what already exists; after that each new item fires once. "Fetch test event" returns the latest one. **Additional Options › Program ID** filters to one program.

**PartnerBee**
- Affiliate › Add to Program: idempotent per email and program, so a re-run returns the same affiliate. No email goes out unless Send Invite is on.
- Affiliate › Get Many (newest first, filter by program, status or search)
- Conversion › Create: attributes the sale by Click ID, Referral Code / Cookie or Customer ID (renewals of a tracked customer). Set External ID to your order ID: the same ID is only recorded once (the output says `deduped`). A customer past the commission window records nothing and the output says why (`ignored`).
- Conversion › Get Many (newest first)

## Credentials

In PartnerBee, open **Settings › API keys** at [dashboard.partnerbee.app](https://dashboard.partnerbee.app) and create a key with the REST API scope (it starts with `beeaff-`). In n8n, create a **PartnerBee API** credential and paste it. Leave **API URL** as `https://api.partnerbee.app`.

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install `@mamutetech/n8n-nodes-partnerbee`.

## Example: record a sale from your checkout

A common flow is **Webhook** (or your shop's trigger) → **PartnerBee › Conversion › Create**.

1. Add a **PartnerBee** node and pick **Conversion** › **Create**.
2. Fill in:
   - **Amount**: the order total, for example `{{ $json.total }}` → `49.90`
   - **Attribute By**: **Referral Code / Cookie**
   - **Value**: the `ref` code or PartnerBee cookie your site stored for the visit, for example `{{ $json.ref }}` → `maria10`
   - **Additional Fields › External ID**: your order ID, for example `{{ $json.order_id }}` → `order_1042`
3. Run the node. The output is the conversion PartnerBee recorded, with `order_amount` and `commission_amount` as numbers and `deduped: false`. Running it again with the same External ID records nothing new and returns the same conversion with `deduped: true`. If the customer is past the commission window, the output is `{ "id": null, "ignored": "..." }` with the reason, and the workflow does not fail.

To act on new affiliates instead, start the workflow with **PartnerBee Trigger** › **New Affiliate** (optionally set **Additional Options › Program ID** to watch one program) and send each new affiliate to your CRM or chat tool.

## Upgrading to 0.1.2

Program ID on the PartnerBee Trigger moved to **Additional Options**. If an existing trigger filtered by program, open it and set **Additional Options › Program ID** again; otherwise it watches all programs.

## Compatibility

Built with `@n8n/node-cli` 0.58 (n8nNodesApiVersion 1).
