import { Link } from 'react-router-dom'
import { PublicStories } from './community.js'
import {
  ArrowDown,
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  Globe2,
  HeartHandshake,
  Layers3,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Menu,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
const logo = import.meta.env.BASE_URL + 'jfw-logo.png'

export function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark" aria-hidden="true">
        <img src={logo} alt="" width={2000} height={2000} />
      </span>
      Jobs for Women
    </Link>
  )
}
const categories = [
  ['Technology', 'Software, IT & data', Layers3],
  ['Business', 'Operations, finance & sales', BriefcaseBusiness],
  ['People & culture', 'HR, recruiting & support', UsersRound],
  ['Health & education', 'Care, learning & development', HeartHandshake],
]
export function Landing() {
  const reduced = useReducedMotion()
  return (
    <>
      <header className="public-header">
        <nav className="public-nav wrap">
          <Brand />
          <div className="nav-links">
            <a href="#home">Home</a>
            <a href="#categories">Find Jobs</a>
            <a href="#employers">For Employers</a>
            <a href="#about">About Us</a>
          </div>
          <div className="nav-actions">
            <Link to="/login">Sign in</Link>
            <Link className="button small" to="/signup">
              Get started <ArrowRight size={15} />
            </Link>
          </div>
          <details className="mobile-nav">
            <summary aria-label="Open menu">
              <Menu />
            </summary>
            <a href="#categories">Find Jobs</a>
            <a href="#employers">For Employers</a>
            <a href="#about">About Us</a>
            <Link to="/login">Sign in</Link>
            <Link to="/signup">Get started</Link>
          </details>
        </nav>
      </header>
      <main id="home">
        <section className="hero wrap">
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <div className="eyebrow">
              <Sparkles size={15} /> A CAREER PLATFORM FOR WOMEN
            </div>
            <h1>
              Your next opportunity <em>starts here.</em>
            </h1>
            <p>
              Build a profile that tells your story and get ready to connect
              with employers who value your talent, at every stage of your
              career.
            </p>
            <div className="hero-actions">
              <Link className="button" to="/signup/job-seeker">
                Find your next job <ArrowRight size={18} />
              </Link>
              <Link className="button secondary" to="/signup/job-poster">
                Hire exceptional talent
              </Link>
            </div>
            <div className="hero-note">
              <ShieldCheck size={17} /> Private profiles and employer review
            </div>
          </motion.div>
          <img
            className="hero-art"
            src={logo}
            alt="JFW — A platform built for women, by women"
            width={2000}
            height={2000}
            fetchPriority="high"
          />
        </section>
        <section id="categories" className="section shaded">
          <div className="wrap">
            <div className="section-head">
              <div>
                <h2>Explore career categories</h2>
                <p>
                  Choose the fields you’d like to work in when you build your
                  profile.
                </p>
              </div>
              <Link className="button secondary small" to="/app/find-jobs">
                Explore jobs
              </Link>
            </div>
            <div className="category-grid">
              {categories.map(([title, description, Icon]) => {
                const Symbol = Icon as typeof Layers3
                return (
                  <Link
                    className="panel category"
                    to="/signup/job-seeker"
                    key={String(title)}
                  >
                    <span className="icon-box">
                      <Symbol size={21} />
                    </span>
                    <strong>{String(title)}</strong>
                    <small>{String(description)}</small>
                  </Link>
                )
              })}
            </div>
          </div>
        </section>
        <section id="about" className="section wrap">
          <h2>How it works</h2>
          <div className="three-col">
            {[
              [
                'Create an account',
                'Choose the candidate or recruiter experience and verify your email.',
              ],
              [
                'Build your profile',
                'Share your career goals or tell us about your organization. Save and return at any time.',
              ],
              [
                'Submit for review',
                'Our team reviews profiles and shares your status in your dashboard.',
              ],
            ].map(([a, b], i) => (
              <article className="panel" key={a}>
                <span className="icon-box">
                  {
                    [
                      <UsersRound key="users" />,
                      <BriefcaseBusiness key="work" />,
                      <ShieldCheck key="shield" />,
                    ][i]
                  }
                </span>
                <h3>{a}</h3>
                <p>{b}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="section shaded" id="employers">
          <div className="wrap two-col">
            <article className="panel">
              <Globe2 />
              <h2>Careers on your terms</h2>
              <p>
                Record your preferences for remote and flexible work, and tell
                us if you’re interested in return-to-work programs.
              </p>
              <Link to="/signup/job-seeker">
                Build your profile <ArrowRight size={16} />
              </Link>
            </article>
            <article className="panel">
              <Building2 />
              <h2>Get your organization ready to hire</h2>
              <p>
                Create a company profile, submit business verification securely,
                and share the kinds of roles you expect to hire for.
              </p>
              <Link to="/signup/job-poster">
                Register as an employer <ArrowRight size={16} />
              </Link>
            </article>
          </div>
        </section>
        <section className="section wrap faq">
          <h2>Frequently asked questions</h2>
          {[
            [
              'Can I apply for jobs today?',
              'Yes. Sign in as a job seeker and complete profile verification to search, save, and apply for open roles.',
            ],
            [
              'Who can see my resume?',
              'Your resume stays private. You and authorized platform administrators can access it.',
            ],
            [
              'Can I register with a personal email?',
              'Yes. Employers can use a personal address. The review team will flag the account for additional checks.',
            ],
            [
              'Can I save my progress?',
              'Yes. Save each step as a draft and return when you’re ready.',
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ArrowDown size={16} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
        <PublicStories />
        <section className="wrap final-cta">
          <h2>Ready to take the next step?</h2>
          <Link className="button" to="/signup">
            Create your account <ArrowRight size={17} />
          </Link>
        </section>
      </main>
      <footer className="wrap footer">
        <Brand />
        <span>Career profiles and employer onboarding</span>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </footer>
    </>
  )
}
