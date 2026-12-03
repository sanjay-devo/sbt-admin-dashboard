import { Link } from 'react-router-dom';
import { Empty } from '../components/ui';
export default function NotFound() {
  return <Empty title="Page not found" text="The page you're looking for doesn't exist." action={<Link to="/" className="btn btn-primary">Go to overview</Link>} />;
}
