import {json} from '../_lib.js';
import {documentVerificationConfig} from '../_documentVerificationConfig.js';
export function GET(){return json({simulated:documentVerificationConfig().enabled});}
