# RIGR Owners App

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Equipment owners and vendors in India are the primary users. They use the app on mobile to register their businesses, list machines and manage related activity. Staff use review and administration tools to manage applications, machines and service requests.

## Product Purpose

Help equipment owners register, upload supporting documents, list machines for hire, participate in Community and track orders and services. Make each task easy to understand on the first reading.

## Operating Context

The existing product is a mobile-first web app with English and Hindi interfaces. Registration involves business and identity documents. Machine listings include details, rental rates, photos and ownership proof, followed by the applicable review flow.

## Capabilities and Constraints

- Preserve existing registration, verification, approval, machine listing, upload and staff review behavior during UI improvements.
- Preserve validation, permissions, saved data, navigation and existing actions when changing presentation.
- Machine ownership proof accepts an RC alone, or both insurance and a purchase invoice; all three are not required.
- Insurance expiry accepts today or a future date and is checked when saving.
- Use the term “Serial / Chassis No.” for the machine identifier field.
- Show accurate statuses and actionable error messages based on the actual result, rather than assumed success or failure.

## Brand Commitments

Preserve the established RIGR identity and existing brand assets unless the user explicitly approves a replacement. Use short, direct language vendors can understand at a glance. Use self-hosted Inter for English and Noto Sans Devanagari for Hindi, with shared type-size and weight tokens across the app.

## Evidence on Hand

- README.md describes the product, roles, workflows and local development setup.
- src/pages/ contains the existing screens and flows.
- shared/interfaceCopy.js contains interface copy and Hindi translations.
- public/ contains existing brand assets.
- The user confirmed this brief during Impeccable setup.

## Product Principles

1. Make the next action and current status clear on the first reading.
2. Preserve working functionality while improving the interface.
3. Remove repeated instructions and keep necessary guidance concise.
4. Use the user's requested mockup approval step before implementing a proposed app redesign.
5. Verify changes against the real component behavior and relevant existing flows.

## Accessibility & Inclusion

Support English and Hindi and prioritize usable mobile layouts. Keep field labels, editing, validation feedback and actions understandable when reducing interface text or adding icons.
