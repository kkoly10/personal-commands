import {createBrokerServer} from './server.mjs';
import {createPostgresDispatcher} from './postgres.mjs';
const {PC_DATABASE_URL,PC_DB_TRANSPORT,PC_BROKER_TOKEN}=process.env;
if(!PC_DATABASE_URL||!PC_DB_TRANSPORT||!PC_BROKER_TOKEN)throw Error('CONNECTION_BROKER_CONFIG_INVALID');
const port=Number(process.env.PC_BROKER_PORT??4310);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('CONNECTION_BROKER_PORT_INVALID');
const database=await createPostgresDispatcher({databaseUrl:PC_DATABASE_URL,transport:PC_DB_TRANSPORT});
const server=createBrokerServer({...database,token:PC_BROKER_TOKEN});
// TLS terminates at the host reverse proxy; the HTTP service binds loopback.
const bind=process.env.PC_BROKER_BIND??'127.0.0.1';
if(!['127.0.0.1','0.0.0.0'].includes(bind))throw Error('CONNECTION_BROKER_BIND_INVALID');
server.listen(port,bind,()=>console.log(JSON.stringify({event:'broker_listening',port,bind})));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(()=>database.close().finally(()=>process.exit(0))));
