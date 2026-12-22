import { useState } from "react";
import {
  Card,
  Text,
  Button,
  Icon,
  BlockStack,
  InlineStack,
  Box,
} from "@shopify/polaris";
import { CheckIcon, XIcon } from "@shopify/polaris-icons";

interface OnboardingStep {
  key: string;
  title: string;
  description?: string;
  isCompleted: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

interface OnboardingChecklistProps {
  steps: OnboardingStep[];
  onDismiss: () => void;
}

export function OnboardingChecklist({ steps, onDismiss }: OnboardingChecklistProps) {
  const activeStep = steps.find((s) => !s.isCompleted);
  return (
    <Card>
      <BlockStack gap="400">
        {/* Header */}
        <InlineStack align="space-between">
          <Text as="h2" variant="headingMd">
            Get started with Bundler
          </Text>
          <Button variant="plain" icon={XIcon} onClick={onDismiss} accessibilityLabel="Dismiss" />
        </InlineStack>

        {/* Steps */}
        <BlockStack gap="300">
          {steps.map((step) => {
            const isActive = step.key === activeStep?.key;

            return (
              <Box
                key={step.key}
                background={isActive ? "bg-surface-secondary" : undefined}
                padding="400"
                borderRadius="200"
              >
                <BlockStack gap="200">
                  <InlineStack gap="300" blockAlign="center">
                    <StepIcon completed={step.isCompleted} />
                    <Text as="h3" variant="headingSm" fontWeight="semibold">
                      {step.title}
                    </Text>
                  </InlineStack>

                  {isActive && step.description && (
                    <Box paddingInlineStart="800">
                      <BlockStack gap="300">
                        <Text as="p" tone="subdued">
                          {step.description}
                        </Text>
                        {step.actionLabel && (
                          <Button variant="primary" onClick={step.onAction}>
                            {step.actionLabel}
                          </Button>
                        )}
                      </BlockStack>
                    </Box>
                  )}
                </BlockStack>
              </Box>
            );
          })}
        </BlockStack>
      </BlockStack>
    </Card>
  );
}

function StepIcon({ completed }: { completed: boolean }) {
  if (completed) {
    return (
      <Box
        background="bg-fill-tertiary"
        borderRadius="full"
        padding="100"
      >
        <Icon source={CheckIcon} tone="base" />
      </Box>
    );
  }

  return (
    <Box
      borderRadius="full"
      borderWidth="025"
      borderColor="border"
      borderStyle="dashed"
      minWidth="24px"
      minHeight="24px"
    />
  );
}
