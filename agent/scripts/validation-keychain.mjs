import {execFileSync} from 'node:child_process';

// Own only the disposable item created by this validator, including filtered runs.
export function validationKeychainItem(service, account, run = execFileSync) {
 let created = false;
 return {
  create(secret) {
   run('/usr/bin/security', ['add-generic-password','-a',account,'-s',service,'-w',secret,'-T','/usr/bin/security'], {stdio:['ignore','ignore','pipe']});
   created = true;
  },
  dispose() {
   if (!created) return;
   run('/usr/bin/security', ['delete-generic-password','-a',account,'-s',service], {stdio:'ignore'});
   created = false;
  }
 };
}
