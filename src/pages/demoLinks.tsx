import { Link } from 'react-router-dom';

/** Preview only: open each kind of referral link, the way a texted link would. */
export function DemoReferralLinks() {
  return (
    <p className="demo-links">Demo referral links: <Link to="/r/demo-chinedu">new to ResQ (Chinedu)</Link> · <Link to="/r/demo-zainab">choose a centre (Zainab)</Link> · <Link to="/r/demo-booked">doctor chose the centre</Link> · <Link to="/r/demo-expired">expired</Link></p>
  );
}
