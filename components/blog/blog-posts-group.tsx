"use client"

import * as React from "react"
import Link from "next/link"
import { AnimatePresence, motion } from "motion/react"
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiNewspaperLine,
} from "@remixicon/react"

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { SidebarGroupLink } from "@/components/sidebar-group-link"
import { getAuthors, type AuthorId } from "@/lib/blog/authors"
import { cn } from "@/lib/utils"

// İstemciye yalnız başlık, link ve yazarlar taşınır.
export type BlogNavItem = {
  title: string
  permalink: string
  authors: AuthorId[]
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
}

function PostAuthorAvatars({ authors }: { authors: readonly AuthorId[] }) {
  return (
    <AvatarGroup className="[--avatar-gap:1.5px] [--avatar-overlap:0.25rem]">
      {getAuthors(authors).map((author) => (
        <Avatar key={author.name} className="size-4">
          {author.avatar ? (
            <AvatarImage src={author.avatar} alt={author.name} />
          ) : null}
          <AvatarFallback className="text-[0.5rem] leading-none">
            {initials(author.name)}
          </AvatarFallback>
        </Avatar>
      ))}
    </AvatarGroup>
  )
}

function PostRow({
  post,
  onNavigate,
}: {
  post: BlogNavItem
  onNavigate: () => void
}) {
  const [hovered, setHovered] = React.useState(false)
  return (
    <SidebarMenuItem
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <SidebarMenuButton asChild tooltip={post.title}>
        <Link href={post.permalink} onClick={onNavigate}>
          <PostAuthorAvatars authors={post.authors} />
          <span className="min-w-0 flex-1 truncate">{post.title}</span>
          <motion.span
            aria-hidden
            className="flex shrink-0 items-center text-muted-foreground"
            initial={false}
            animate={hovered ? { opacity: 1, x: 0 } : { opacity: 0, x: -4 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
          >
            <RiArrowRightLine className="size-3.5!" />
          </motion.span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

export function BlogPostsGroup({
  posts,
  className,
}: {
  posts: BlogNavItem[]
  className?: string
}) {
  const { isMobile, setOpenMobile } = useSidebar()
  const [collapsed, setCollapsed] = React.useState(false)

  const handleNavClick = React.useCallback(() => {
    if (isMobile) setOpenMobile(false)
  }, [isMobile, setOpenMobile])

  if (posts.length === 0) return null

  return (
    <>
      <SidebarGroup
        className={cn(
          "group/section shrink-0 group-data-[collapsible=icon]:hidden",
          className
        )}
      >
        <SidebarGroupLabel asChild>
          <button
            onClick={() => setCollapsed((p) => !p)}
            className="flex w-full cursor-pointer items-center justify-start text-left"
          >
            <span className="inline-flex w-fit items-center gap-1.5 transition-colors hover:text-sidebar-foreground [&:hover>svg]:opacity-100">
              <span>Blog Gönderileri</span>
              <RiArrowDownSLine
                className={cn(
                  "size-3.5 opacity-0 transition-[opacity,rotate] duration-200",
                  collapsed && "-rotate-90"
                )}
              />
            </span>
          </button>
        </SidebarGroupLabel>
        <SidebarGroupLink
          href="/blog"
          label="Tüm blog gönderileri"
          onNavigate={handleNavClick}
        />
        <AnimatePresence initial={false}>
          {!collapsed && (
            <SidebarGroupContent>
              <SidebarMenu>
                {posts.map((post, i) => (
                  <motion.div
                    key={post.permalink}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.1, delay: i * 0.008 }}
                  >
                    <PostRow post={post} onNavigate={handleNavClick} />
                  </motion.div>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          )}
        </AnimatePresence>
      </SidebarGroup>

      {/* Rayda listenin yerine tek satır /blog bağlantısı. */}
      <SidebarGroup
        className={cn(
          "hidden shrink-0 group-data-[collapsible=icon]:block",
          className
        )}
      >
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Blog Gönderileri">
                <Link href="/blog" onClick={handleNavClick}>
                  <RiNewspaperLine />
                  <span>Blog Gönderileri</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  )
}
