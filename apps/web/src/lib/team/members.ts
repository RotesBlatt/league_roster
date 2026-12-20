/** The subset of a member the admin page can change — mirrors `PATCH /api/members/:id`. */
export type MemberPatch = {
  role?: 'captain' | 'member'
  status?: 'active' | 'disabled'
}
