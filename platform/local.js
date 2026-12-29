// Local setup uses a separate file so the existing single-number bot stays untouched.
import { existsSync,writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const file='.env.desk-local';
if (!existsSync(file)) {
  if (existsSync('.platform-data')) throw Error('Restore the original .env.desk-local key before starting.');
  const options=[
    'DESK_LOCAL=1',
    'DESK_ADMIN=admin',
    'DESK_PASSWORD='+randomBytes(18).toString('base64url'),
    'DESK_KEY='+randomBytes(32).toString('base64'),
    'PORT=3100',
  ];
  writeFileSync(file,options.join('\n')+'\n',{mode:0o600,flag:'wx'});
}
if (process.env.DESK_DATABASE_URL) throw Error('Unset DESK_DATABASE_URL for the local-only command.');
console.log('Local workspace at http://127.0.0.1:3100 · initial login in .env.desk-local');
