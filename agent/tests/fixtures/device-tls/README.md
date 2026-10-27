The certificate and private key here are public, synthetic TLS test fixtures.
They must never be used for an installed hub. The installer generates a new
3072-bit private key on the owner's Mac and pins its certificate in invitations.

The untrusted-server pair and untrusted-root certificate are also public,
synthetic fixtures. They reproduce a rejected self-signed chain before the
owned server switches to the approved test certificate. No OS root store is
changed by the tests; the temporary CA signing key was removed after creation.
