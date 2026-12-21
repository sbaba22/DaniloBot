// Imposta una password provvisoria per un giocatore che l'ha dimenticata.
//   ADMIN_SECRET=... npm run reset-password -- <indirizzo del server> <nome utente>
const [base, username] = process.argv.slice(2);
const secret = process.env.ADMIN_SECRET;
if (!base || !username || !secret) {
  console.error('Uso: ADMIN_SECRET=... npm run reset-password -- <indirizzo> <nome utente>');
  process.exit(1);
}
const res = await fetch(new URL('/api/admin/reset-password', base), {
  method: 'POST',
  headers: { authorization: `Bearer ${secret}` },
  body: JSON.stringify({ username }),
});
const data = await res.json();
if (!res.ok) {
  console.error('Errore:', data.error);
  process.exit(1);
}
console.log(`Password provvisoria di ${data.username}: ${data.password}`);
