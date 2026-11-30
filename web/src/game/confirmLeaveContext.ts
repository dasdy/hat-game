import { createContext } from 'react'

/**
 * Whether Leave needs a second tap. Online, Leave during Submission and Play clears the rejoin
 * token and the roster is already locked, so the Player is out for the night; GameRouter turns
 * this on for those stages. A Local game stays resumable from the splash, so it leaves at once.
 */
export const ConfirmLeaveContext = createContext(false)
