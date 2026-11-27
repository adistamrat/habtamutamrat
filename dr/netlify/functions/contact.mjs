import { handleSubmission } from '../lib/submit.mjs';
import { validateContact } from '../lib/validate.mjs';

export default (req, context) => handleSubmission(req, context, {
  scope: 'contact', prefix: 'M', type: 'message',
  validate: validateContact,
  thanksPage: '/thank-you.html', errorPage: '/contact.html',
  build: (v) => ({
    sender: { name: v.fullName, email: v.email, phone: v.phone },
    message: { inquiryType: v.inquiryType, message: v.message, insuranceProvider: v.insuranceProvider, invoiceNumber: v.invoiceNumber, referringDoctor: v.referringDoctor, referringFacility: v.referringFacility },
  }),
});
export const config = { path: '/api/contact' };
