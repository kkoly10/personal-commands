import { nativeUI } from '../native-ui.mjs';
import { AgentError } from '../errors.mjs';
export function createCredentialTools(config) {
 return { async fillKeychain(args) {
  if(process.platform!=='darwin') throw new AgentError('Keychain requires macOS.','MACOS_REQUIRED');
  const expectedOrigin=args.expectedOrigin ? new URL(args.expectedOrigin).origin : undefined;
  return nativeUI({...args,expectedOrigin,action:'fill_credential',app:args.expectedApp,killSwitchFile:config.killSwitchFile});
 }};
}
