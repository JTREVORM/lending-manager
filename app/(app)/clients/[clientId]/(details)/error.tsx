'use client';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export default function ClientDetailsError() {
  return (
    <Alert tone="danger" title="Client details could not be loaded">
      <p className="mb-3">Try loading this page again.</p>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </Alert>
  );
}
