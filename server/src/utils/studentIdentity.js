// Rules that tie a student's registration number, university email and program together.
//
//   email:  fa24-bcs-001@isbstudent.comsats.edu.pk
//   regNo:  FA24-BCS-001       (must equal the part of the email before @, any letter case)
//   program code in the regNo: BCS  (must equal the code of the program chosen for the student)
//
// Program codes are NOT listed here: they come from the Program collection (BCS, BSE, BAI...),
// so a program added later on the Users > Programs tab works without changing code.
// The same rules run in the browser (client/src/config/studentIdentity.js) to give early
// messages, and here on the server so they cannot be skipped.

// Session (FA, SP or SU) + 2-digit year, the program code, then the roll number.
const REG_NO_PATTERN = /^(FA|SP|SU)(\d{2})-([A-Z]{2,8})-(\d{3,4})$/;

function parseRegNo(regNo) {
  const m = REG_NO_PATTERN.exec(String(regNo || '').trim().toUpperCase());
  return m ? { session: m[1], year: m[2], programCode: m[3], roll: m[4] } : null;
}

// Returns a list of { field, message } problems; empty when everything matches.
function studentIdentityProblems({ email, regNo, programCode }) {
  const problems = [];
  const reg = String(regNo || '').trim().toUpperCase();
  const parsed = parseRegNo(reg);
  if (!parsed) {
    problems.push({ field: 'regNo', message: 'Registration number must look like FA24-BCS-001 (session and year, program code, roll number).' });
    return problems;
  }
  const local = String(email || '').trim().split('@')[0].toUpperCase();
  if (local !== reg) {
    problems.push({ field: 'email', message: `The email must start with the registration number: ${reg.toLowerCase()}@...` });
  }
  if (programCode && parsed.programCode !== String(programCode).toUpperCase()) {
    problems.push({
      field: 'program',
      message: `Registration number ${reg} has program code ${parsed.programCode}, but the selected program is ${String(programCode).toUpperCase()}.`,
    });
  }
  return problems;
}

module.exports = { REG_NO_PATTERN, parseRegNo, studentIdentityProblems };
