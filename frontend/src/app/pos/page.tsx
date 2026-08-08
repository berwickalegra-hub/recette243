import { redirect } from 'next/navigation';

// TODO(Task 21): resolve the caller's last-used commerce slug from a
// cookie instead of hardcoding the dev seed's slug.
export default function PosIndexPage() {
  redirect('/pos/depot-mbote/login');
}
