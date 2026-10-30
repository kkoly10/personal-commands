import {startInstalledBrowserService} from '../src/companion/browser-installed-entry.mjs';
try{process.exitCode=(await startInstalledBrowserService()).exitCode;}
catch(error){console.error(JSON.stringify({event:'browser-fleet-startup-failed',code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'BROWSER_FLEET_STARTUP_FAILED'}));process.exitCode=1;}
