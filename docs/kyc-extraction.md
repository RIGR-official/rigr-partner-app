# Vendor document verification

Apply `20261219140000_kyc_document_extraction.sql`, `20261222130000_vendor_verification_workflow.sql`, and `20261222132000_vendor_registration_final_decision.sql` in migration order, after their existing schema prerequisites. The latest submission route uses `decide_vendor_registration`.

Configure the server in Vercel and on the local test server.

```dotenv
KYC_EXTRACTION_ENABLED=true
OPENAI_KYC_MODEL=gpt-5.4-mini
OPENAI_API_KEY=<server-only key>
GSTINAPI_KEY=<server-only GST verification key>
```

Each registration PDF, JPG, PNG or WebP file is limited to 1 MB. Selecting a file saves it in private Supabase Storage and starts authenticated OpenAI extraction. Extraction reads document type, visible fields and visible issues such as covered information, missing pages and explicit specimen markings. The prompt applies checks appropriate to the document type. Missing fields remain null. The response to the browser has processing status only. Private extraction results are bound to the file path and extraction version, so a replacement requires fresh results.

GST prechecks can run alongside extraction when the vendor enters a GSTIN. If the vendor uploads a GST certificate with its input blank, the app gets the GSTIN from that certificate after extraction and checks it using GSTINAPI. Results are cached privately for ten minutes. For non-GST registration the app compares PAN, bank proof and address proof. PAN and bank details are compared across documents, without a PAN or bank API. This workflow checks consistency and visible document quality. Issuer authenticity and bank account control require independent evidence.

The first completed submission returns one acceptance or rejection. Acceptance gives the vendor access immediately. Rejection records the reasons and creates one in-app notification. An approved Meta utility template with one body variable can also send that reason using `WHATSAPP_REGISTRATION_CORRECTION_TEMPLATE`. Phone push uses the vendor’s existing subscription. When the vendor changes the same rejected application and resubmits, it enters the staff review queue. Background extraction on replacement files is advisory for staff. A provider outage keeps the application saved for retry.

The backend applies these rules to self-service registration. Staff-created registrations retain their existing controls. Run the verification suites with `node --test tests/vendor-verification.test.js tests/gst-verification.test.js tests/kyc-extraction.test.js`. Set `RIGR_PGLITE_MODULE` to a local PGlite installation to run the isolated migration tests in `tests/vendor-verification-db.test.js`.
