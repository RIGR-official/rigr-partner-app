import * as documentVerificationMode from './document-verification-mode.js';
import * as createAdmin from './create-admin.js';
import * as authEmail from './auth-email.js';
import * as createVendor from './create-vendor.js';
import * as digest from './digest.js';
import * as docUrl from './doc-url.js';
import * as editMessage from './edit-message.js';
import * as extractKyc from './extract-kyc.js';
import * as healthAlert from './health-alert.js';
import * as moderate from './moderate.js';
import * as notify from './notify.js';
import * as notificationWorker from './notification-worker.js';
import * as passwordLogin from './password-login.js';
import * as post from './post.js';
import * as pushConfirmation from './push-confirmation.js';
import * as removeUser from './remove-user.js';
import * as sessionPolicy from './session-policy.js';
import * as sendOtp from './send-otp.js';
import * as teaser from './teaser.js';
import * as translate from './translate.js';
import * as translateInterface from './translate-interface.js';
import * as verifyKyc from './verify-kyc.js';
import * as verifyOtp from './verify-otp.js';
import * as updateVendor from './update-vendor.js';
import * as whatsappWebhook from './whatsapp-webhook.js';

export default {
  'document-verification-mode':documentVerificationMode,
  'auth-email': authEmail,
  'create-admin': createAdmin, 'create-vendor': createVendor, digest, 'doc-url': docUrl, 'edit-message': editMessage,
  'health-alert': healthAlert, moderate, notify, 'notification-worker': notificationWorker,
  'extract-kyc': extractKyc,
  'password-login': passwordLogin, 'session-policy': sessionPolicy,
  'push-confirmation': pushConfirmation, 'remove-user': removeUser,
  post, 'send-otp': sendOtp, teaser, translate,
  'translate-interface': translateInterface, 'update-vendor': updateVendor,
  'verify-kyc': verifyKyc, 'verify-otp': verifyOtp,
  'whatsapp-webhook': whatsappWebhook,
};
