// FaceTime adapter placeholder for the GitHub handoff.
//
// The full v0.4 implementation was built and tested in the local artifact, but
// this repository handoff intentionally leaves live FaceTime actions for Codex
// to implement and validate on the user's Mac where Accessibility labels and
// permissions can be verified.
//
// Required API: status, prepareCall, confirmCall, answer, decline, end.

function notInstalled(action) {
  const error = new Error(
    `FaceTime ${action} requires the macOS-local implementation. See CODEX_IMPLEMENTATION_PROMPT.md and docs/FACETIME-HANDOFF.md.`
  );
  error.code = 'FACETIME_LOCAL_IMPLEMENTATION_REQUIRED';
  throw error;
}

export function createFaceTimeTools() {
  return {
    async status() {
      return {
        available: false,
        implementation: 'macOS-local validation required',
        next: 'Implement and validate through macOS Accessibility on the target Mac.'
      };
    },
    async prepareCall() { return notInstalled('prepare_call'); },
    async confirmCall() { return notInstalled('confirm_call'); },
    async answer() { return notInstalled('answer'); },
    async decline() { return notInstalled('decline'); },
    async end() { return notInstalled('end'); }
  };
}
