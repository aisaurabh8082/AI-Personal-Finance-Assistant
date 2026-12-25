import { configure } from '@testing-library/react'

// Instrumented React renders can exceed the default one-second DOM wait.
// The debounce tests use a fake clock and still enforce the exact deadline.
configure({ asyncUtilTimeout: 3000 })

// Native modal focus and Escape behavior are verified in Chromium.
HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
