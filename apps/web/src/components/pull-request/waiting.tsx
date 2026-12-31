import { ArrowUpRight, Check, CircleArrowRight, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { getExternalLinkProps } from "../kit/controls.tsx";
import { shortSha } from "../kit/format.ts";
import { EmptyState } from "../kit/notice.tsx";
import { PageTitle } from "../kit/shell.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../ui/button.tsx";
import { Frame } from "../ui/frame.tsx";
import { HeadingLevel } from "../ui/heading.tsx";
import { List, ListItem } from "../ui/list.tsx";
import { Skeleton, SkeletonBox, SkeletonLine } from "../ui/skeleton.tsx";
import { Text } from "../ui/text.tsx";
import { getPullUrl, getWorkflowsUrl } from "./pull-data.ts";
import type { PullRead } from "./pull-data.ts";

interface GitHubButtonProps {
  href: string;
  children: string;
  primary?: boolean;
}

function GitHubButton({ href, children, primary }: GitHubButtonProps) {
  return (
    <Button
      $layer={primary ? "brand" : undefined}
      $lightnessPush={primary ? undefined : true}
      render={<a {...getExternalLinkProps(href)} />}
    >
      <ButtonLabel>{children}</ButtonLabel>
      <ButtonSlot>
        <ArrowUpRight />
      </ButtonSlot>
    </Button>
  );
}

export interface WaitingPullProps {
  pull: PullRead;
  pullNumber: string;
  /** True while a read runs. */
  reading: boolean;
  onCheckAgain: () => void;
  /** The notice of a failed later read. */
  band?: ReactNode;
}

/** The page of a pull request whose review is not ready. */
export function WaitingPull({ pull, pullNumber, reading, onCheckAgain, band }: WaitingPullProps) {
  const { repository, title, headSha, attempt } = pull;
  return (
    <>
      <PageTitle
        description={
          <span className="flex flex-wrap gap-x-3">
            {title && <span>{`#${pullNumber}`}</span>}
            {headSha && <Text $font="mono">{shortSha(headSha)}</Text>}
            {attempt && attempt > 1 && <span>{`Attempt ${attempt}`}</span>}
          </span>
        }
        actions={
          <GitHubButton href={getPullUrl(repository, pullNumber)}>Pull request</GitHubButton>
        }
      >
        {title ?? `Pull request #${pullNumber}`}
      </PageTitle>
      {band}
      <HeadingLevel>
        <PullState pull={pull} reading={reading} onCheckAgain={onCheckAgain} />
      </HeadingLevel>
    </>
  );
}

type PullStateProps = Pick<WaitingPullProps, "pull" | "reading" | "onCheckAgain">;

function PullState({ pull, reading, onCheckAgain }: PullStateProps) {
  if (pull.state === "not-required") {
    return (
      <EmptyState icon={Check} tone="success" title="No visual review needed">
        This pull request changes nothing that a screenshot can show.
      </EmptyState>
    );
  }
  if (pull.state === "failed") {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="The capture failed"
        action={
          <GitHubButton primary href={pull.workflowUrl ?? getWorkflowsUrl(pull.repository)}>
            Open the workflow
          </GitHubButton>
        }
      >
        Run the visual tests again in the CI. The review opens from the new attempt.
      </EmptyState>
    );
  }
  if (pull.state === "replaced") {
    return (
      <EmptyState icon={CircleArrowRight} title="This attempt was replaced">
        It closed before its screenshots were complete. Open the review from the newest check of the
        pull request.
      </EmptyState>
    );
  }
  return (
    <Frame $layer $border $rounded="2xl" $p={6} className="grid justify-items-start gap-6">
      <List $marker="circle" guide aria-label="Steps to the review">
        <ListItem progress="indeterminate">
          <p className="font-medium">Capture</p>
          <Text $ink={70} render={<p />}>
            The CI takes a screenshot of each component.
          </Text>
        </ListItem>
        <ListItem checked={false}>
          <Text $ink={70} $weight="medium" render={<p />}>
            Compare
          </Text>
          <Text $ink={60} render={<p />}>
            Each screenshot is compared with the baseline.
          </Text>
        </ListItem>
        <ListItem checked={false}>
          <Text $ink={70} $weight="medium" render={<p />}>
            Review
          </Text>
          <Text $ink={60} render={<p />}>
            This page opens the review when it is ready.
          </Text>
        </ListItem>
      </List>
      <Button $lightnessPush disabled={reading} accessibleWhenDisabled onClick={onCheckAgain}>
        {reading ? "Checking…" : "Check again"}
      </Button>
    </Frame>
  );
}

export interface WaitingPullSkeletonProps {
  /** The number from the address. It shows at once, before any data. */
  pullNumber: string;
  /** The repository, when the page already knows it. */
  repository?: string;
  /** The notice of a failed load, in the place of the shape. */
  band?: ReactNode;
}

/** The shape of the page before the pull request loads. */
export function WaitingPullSkeleton({ pullNumber, repository, band }: WaitingPullSkeletonProps) {
  return (
    <>
      <PageTitle
        actions={
          repository && (
            <GitHubButton href={getPullUrl(repository, pullNumber)}>Pull request</GitHubButton>
          )
        }
      >
        {`Pull request #${pullNumber}`}
      </PageTitle>
      {band}
      {!band && (
        <Skeleton aria-hidden className="grid gap-4">
          <SkeletonLine className="w-48" />
          <SkeletonBox className="h-48 rounded-2xl" />
        </Skeleton>
      )}
    </>
  );
}
