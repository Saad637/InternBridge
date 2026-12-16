// Browser copies of the server's student checks, so mistakes show up before saving.
// The server checks the same rules again (server/src/utils/studentIdentity.js and
// server/src/validators/student.validators.js), so these cannot be bypassed.

// ---- Phone and CNIC ----

// Pakistani mobile: 03XX-XXXXXXX (also +92 3XX XXXXXXX or 0092...; spaces and dashes ignored).
const PK_MOBILE = /^(?:\+92|0092|0)(3\d{2})(\d{7})$/;
export const PHONE_MESSAGE = 'Enter a Pakistani mobile number like 0300-1234567 or +92 300 1234567.';
export const phoneError = (value) => (!value.trim() || PK_MOBILE.test(value.replace(/[\s-]/g, '')) ? '' : PHONE_MESSAGE);

// CNIC: XXXXX-XXXXXXX-X.
const CNIC = /^\d{5}-\d{7}-\d$/;
export const CNIC_MESSAGE = 'CNIC must be 13 digits in the format 12345-1234567-1.';
export const cnicError = (value) => (!value.trim() || CNIC.test(value.trim()) ? '' : CNIC_MESSAGE);

// Puts the dashes in while the student types: "3520212345671" -> "35202-1234567-1".
export function formatCnic(value) {
  const d = value.replace(/\D/g, '').slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

// ---- Registration number, email and program ----

// FA24-BCS-001: session and year, program code, roll number.
const REG_NO = /^(FA|SP|SU)(\d{2})-([A-Z]{2,8})-(\d{3,4})$/;

// Problems with a new student's registration number, email and program, as { field: message }.
// programCode is the code of the program picked in the form (from the server's program list).
export function studentIdentityErrors({ email = '', regNo = '', programCode = '' }) {
  const errors = {};
  const reg = regNo.trim().toUpperCase();
  if (!reg) return errors;
  const m = REG_NO.exec(reg);
  if (!m) {
    errors.regNo = 'Registration number must look like FA24-BCS-001.';
    return errors;
  }
  const local = email.trim().split('@')[0].toUpperCase();
  if (email.trim() && local !== reg) errors.email = `The email must start with the registration number: ${reg.toLowerCase()}@...`;
  if (programCode && m[3] !== programCode.toUpperCase()) {
    errors.program = `Registration number ${reg} has program code ${m[3]}, but the selected program is ${programCode.toUpperCase()}.`;
  }
  return errors;
}
