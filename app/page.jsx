import Link from 'next/link'
import { ArrowDownRight, ArrowRight, BookOpen, CalendarDays, Check, ChevronDown, ClipboardCheck, GraduationCap, LayoutGrid, Play, Receipt, School, Users, WalletCards } from 'lucide-react'
import ModuleExplorer from './ModuleExplorer'
import styles from './landing.module.css'

const roles = [
  { title: 'Principal', icon: School, summary: 'Run the school office', items: ['Enroll students and manage class rosters', 'Issue vouchers and review balances', 'Publish exam results and notices'] },
  { title: 'Teacher', icon: ClipboardCheck, summary: 'Manage your classroom records', items: ['Transfer the paper attendance register', 'Enter subject marks for review', 'Check student progress by class'] },
  { title: 'Student', icon: GraduationCap, summary: 'Find your own school records', items: ['Check attendance and fee balances', 'Read published results and notices', 'Print a student progress report'] },
]

const questions = [
  ['Can we try it before registering?', 'Yes. Open the live demo to explore Bright Future School with fictional records as a principal, teacher, or student.'],
  ['Can teachers keep taking attendance on paper?', 'Yes. Teachers can take attendance on paper in class, then open Novbix and enter the register by class, section, and date.'],
  ['What does the 30-day trial include?', 'Your trial starts when you activate your school after setup. Invite your teachers and students from the principal workspace. No payment details are required.'],
  ['How do fee vouchers work?', 'A principal can issue a monthly voucher in PKR, print it, and record full or partial payments. The fee ledger shows what was charged, paid, and still due.'],
]

function Brand({ href = '/' }) {
  return <Link href={href} className={styles.brand}><span><BookOpen size={21} aria-hidden="true" /></span><strong>Novbix School</strong></Link>
}

function DashboardPreview() {
  return <figure className={styles.dashboard} aria-label="Sample principal workspace">
    <div className={styles.windowBar}><div className={styles.windowDots} aria-hidden="true"><i/><i/><i/></div><span>Bright Future School</span><span className={styles.sampleLabel}>Demo data</span></div>
    <div className={styles.windowBody}>
      <div className={styles.windowNav} aria-hidden="true">{[LayoutGrid, Users, Receipt, CalendarDays, GraduationCap].map((Icon, i) => <span key={i}><Icon size={17}/></span>)}</div>
      <div className={styles.windowContent}>
        <span className={styles.previewLabel}>Principal overview</span>
        <h2>School at a glance</h2>
        <div className={styles.figures}>
          <div><Users size={17}/><span>Enrolled students</span><strong>12</strong></div>
          <div><WalletCards size={17}/><span>Outstanding fees</span><strong>PKR 3,000</strong></div>
        </div>
        <div className={styles.activity}>
          <strong>Recent school records</strong>
          <div><span className={styles.activityIcon}><Users size={16}/></span><span><strong>Class register</strong><small>Grade 7 / Section A</small></span><b className={styles.published}>Available</b></div>
          <div><span className={styles.activityIcon}><GraduationCap size={16}/></span><span><strong>Midterm marksheet</strong><small>Ayesha Khan / Grade 7</small></span><b className={styles.published}>Published</b></div>
        </div>
      </div>
    </div>
  </figure>
}

export default function Landing() {
  return <div className={styles.site}>
    <a className={styles.skip} href="#main">Skip to content</a>
    <header className={styles.header}><div className={styles.shell}>
      <Brand />
      <nav aria-label="Main navigation"><a href="#modules">Features</a><a href="#portals">Portals</a><a href="#walkthrough">Demo guide</a><a href="#faq">FAQ</a></nav>
      <div className={styles.headerActions}><Link className={styles.signIn} href="/trial?mode=signin">Sign in</Link><Link className={styles.primary} href="/trial">Start free trial</Link></div>
    </div></header>
    <main id="main">
      <section className={styles.hero}><div className={styles.shell}>
        <div className={styles.heroMain}>
          <div className={styles.heroCopy}>
            <p className={styles.overline}><School size={17}/> School management software</p>
            <h1>From the first bell to the <em>final report card.</em></h1>
            <p>Manage enrolment, attendance, fees and exam results in one workspace for principals, teachers and students.</p>
            <div className={styles.actions}><Link className={styles.primary} href="/demo"><Play size={17} aria-hidden="true"/> Open live demo</Link><Link className={styles.secondary} href="/trial">Start free trial <ArrowRight size={17} aria-hidden="true"/></Link></div>
            <p className={styles.trialNote}><Check size={17} aria-hidden="true"/> Demo uses sample records. No registration needed.</p>
          </div>
          <DashboardPreview/>
        </div>
        <div className={styles.quickLinks} aria-label="Explore Novbix">
          <a href="#modules"><BookOpen size={19}/> Explore school features <ArrowDownRight size={16}/></a><a href="#portals"><Users size={19}/> Meet the three portals <ArrowDownRight size={16}/></a><a href="#walkthrough"><Play size={19}/> Follow the demo guide <ArrowDownRight size={16}/></a>
        </div>
      </div></section>

      <section className={styles.section} id="modules"><div className={styles.shell}>
        <div className={styles.sectionIntro}><h2>Everyday school operations</h2><p>Explore each feature with a sample record.</p></div>
        <ModuleExplorer />
      </div></section>

      <section className={styles.portals} id="portals"><div className={styles.shell}>
        <div className={styles.sectionIntro}><h2>One school. Three portals.</h2></div>
        <div className={styles.roleGrid}>{roles.map(({ title, icon: Icon, summary, items }) => <article className={styles.role} key={title}>
          <span className={styles.roleIcon}><Icon size={24}/></span><h3>{title}</h3><p>{summary}</p>
          <ul>{items.map(item => <li key={item}><Check size={16} aria-hidden="true"/>{item}</li>)}</ul>
        </article>)}</div>
        <Link href="/demo" className={styles.inlineLink}><Play size={16} aria-hidden="true"/> Try the three portals</Link>
      </div></section>

      <section className={styles.section} id="walkthrough"><div className={styles.shell}>
        <div className={styles.walkthrough}>
          <div className={styles.sectionIntro}><h2>Try a result from start to finish</h2><p>Follow one marksheet across all three portals in the demo.</p>
            <Link href="/demo" className={styles.primary}>Open live demo <ArrowRight size={17} aria-hidden="true"/></Link></div>
          <ol className={styles.demoSteps}>
            <li><ClipboardCheck size={22} aria-hidden="true"/><div><h3>Teacher enters marks</h3><p>Choose a class, section, shift, student and term. Save the subject marks for review.</p></div></li>
            <li><School size={22} aria-hidden="true"/><div><h3>Principal publishes the result</h3><p>Review the totals and grade, then publish the marksheet.</p></div></li>
            <li><GraduationCap size={22} aria-hidden="true"/><div><h3>Student opens the report card</h3><p>Find the published result by year and term, then download the PDF.</p></div></li>
          </ol>
        </div>
      </div></section>

      <section className={styles.faqSection} id="faq"><div className={styles.shell + ' ' + styles.faqLayout}>
        <div className={styles.sectionIntro}><h2>Questions schools ask</h2></div>
        <div className={styles.faq}>{questions.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={19} aria-hidden="true"/></summary><p>{answer}</p></details>)}</div>
      </div></section>

      <section className={styles.trialSection} id="trial"><div className={styles.shell}>
        <div className={styles.trialCard}>
          <div><p className={styles.overline}><CalendarDays size={18}/> 30-day school trial</p><h2>Try it with your school team.</h2><p>Register your school, set up your classes, and activate your 30-day trial.</p></div>
          <div className={styles.trialActions}><Link className={styles.primary} href="/trial">Start free trial</Link><Link className={styles.secondary} href="/demo">Open live demo</Link></div>
        </div>
      </div></section>
    </main>
    <footer className={styles.footer}><div className={styles.shell}><div><Brand/><small>By Novbix IT Solutions</small></div><nav aria-label="Footer navigation"><a href="#modules">Features</a><Link href="/demo">Live demo</Link><Link href="/trial?mode=signin">School sign-in</Link></nav></div></footer>
  </div>
}

