import { Link } from 'react-router';
import { Compass } from 'lucide-react';
import { useDocumentTitle } from '@tessera/shared/hooks.js';
import { Button, EmptyState } from '@tessera/shared/ui.jsx';

export default function NotFound() {
  useDocumentTitle('Page not found · Tessera');
  return (
    <EmptyState icon={Compass} title="Page not found" action={<Button as={Link} to="/">Back to overview</Button>} className="pt-20">
      The page you were looking for doesn't exist or has moved.
    </EmptyState>
  );
}
