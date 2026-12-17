import './style.css'
import './workspace.css'
export const metadata = { title: 'Novbix School | School Management', description: 'Manage student records, fee vouchers, attendance, exams, and student reports with Novbix School.' }
export default function Layout({ children }) {
  // Extensions such as ColorZilla can add attributes to body before hydration.
  return <html lang="en"><body suppressHydrationWarning>{children}</body></html>
}


