import * as createAdmin from './create-admin.js';
import * as createVendor from './create-vendor.js';
import * as digest from './digest.js';
import * as docUrl from './doc-url.js';
import * as editMessage from './edit-message.js';
import * as healthAlert from './health-alert.js';
import * as machineDocCheck from './machine-doc-check.js';
import * as moderate from './moderate.js';
import * as notify from './notify.js';
import * as photoCheck from './photo-check.js';
import * as post from './post.js';
import * as registerVendor from './register-vendor.js';
import * as sendOtp from './send-otp.js';
import * as teaser from './teaser.js';
import * as translate from './translate.js';
import * as verifyKyc from './verify-kyc.js';
import * as verifyOtp from './verify-otp.js';

export default {
  'create-admin': createAdmin, 'create-vendor': createVendor, digest, 'doc-url': docUrl, 'edit-message': editMessage,
  'health-alert': healthAlert, 'machine-doc-check': machineDocCheck, moderate, notify,
  'photo-check': photoCheck, post, 'register-vendor': registerVendor, 'send-otp': sendOtp, teaser, translate,
  'verify-kyc': verifyKyc, 'verify-otp': verifyOtp,
};
