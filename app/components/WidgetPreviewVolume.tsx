import {
  Card,
  BlockStack,
  Text,
  InlineStack,
  Badge,
  Box,
  Icon,
} from "@shopify/polaris";
import { CheckIcon } from "@shopify/polaris-icons";
import {
  calculateDiscountedPrice,
  formatPrice,
  formatSavingsText,
} from "../utils/price-calculator";
import { useState } from "react";

interface QuantityBreak {
  quantity: number;
  discountType: string;
  discountValue: number;
  description: string;
  savingsText: string;
  freeShipping?: boolean;
}

interface WidgetPreviewProps {
  title: string;
  breaks: QuantityBreak[];
  basePrice?: number;
  currency?: string;
  colors?: {
    primary?: string;
    secondary?: string;
    accent?: string;
  };
}

export function WidgetPreviewVolume({
  title,
  breaks,
  basePrice = 29.99,
  currency = "USD",
  colors = {
    primary: "#5C6AC4",
    secondary: "#47C1BF",
    accent: "#00848E",
  },
}: WidgetPreviewProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Sort breaks by quantity
  const sortedBreaks = [...breaks].sort((a, b) => a.quantity - b.quantity);

  return (
    <div style={{ position: "sticky", top: "20px" }}>
      <Card>
        <BlockStack gap="400">
          {/* Preview Header */}
          <InlineStack align="space-between" blockAlign="center">
            <span
              style={{
                color: "#fff",
                fontSize: "13px",
                fontWeight: 500,
                backgroundColor:"#6f47dd",
                padding:"2px 10px",
                borderRadius:"5px"
              }}
            >
              Widget Preview Live...
            </span>
            {/* <Badge tone="info">Widget Preview Live...</Badge> */}
          </InlineStack>

          <BlockStack gap="400">
            {/* Title */}
            <Box padding="300">
              <Text as="p" variant="headingMd" fontWeight="bold">
                {title || "BUY IN BULK AND GET A DISCOUNT!"}
              </Text>
            </Box>

            {/* Quantity Breaks List */}
            <BlockStack gap="200">
              {sortedBreaks.map((breakItem, index) => {
                const calculation = calculateDiscountedPrice(
                  basePrice,
                  breakItem.quantity,
                  breakItem.discountType,
                  breakItem.discountValue,
                );

                const isSelected = index === selectedIndex;
                const hasSavings = calculation.savings > 0;

                return (
                  <Box
                    key={index}
                    padding="400"
                    background={
                      isSelected ? "bg-fill-info-secondary" : "bg-surface"
                    }
                    borderColor={isSelected ? "border-brand" : "border"}
                    onClick={() => setSelectedIndex(index)}
                    style={{
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                      border: "1px solid #ccc",
                      borderRadius: "5px",
                      padding: "10px 0px",
                      boxShadow: isSelected
                        ? `0 0 0 2px ${colors.primary}`
                        : "none",
                    }}
                  >
                    <InlineStack
                      align="space-between"
                      blockAlign="start"
                      wrap={false}
                    >
                      {/* Left Side: Radio + Description */}
                      <InlineStack gap="300" blockAlign="start" wrap={false}>
                        {/* Custom Radio Button */}

                        <div
                          style={{
                            width: "8px",
                            height: "8px",
                            backgroundColor: "white",
                            borderRadius: "50%",
                          }}
                        />

                        {/* Description */}
                        <BlockStack gap="100">
                          <Text as="p" variant="bodyMd">
                            {breakItem.description}
                          </Text>
                          {hasSavings && (
                            <InlineStack
                              gap="200"
                              blockAlign="center"
                              align="center"
                            >
                              <div
                                style={{
                                  backgroundColor: "#5b2ed8e0",
                                  padding: "2px 50px",
                                  borderRadius: "5px",
                                  display: "inline-flex",
                                  alignItems: "center",
                                }}
                              >
                                <span
                                  style={{
                                    color: "#fff",
                                    fontSize: "13px",
                                    fontWeight: 500,
                                  }}
                                >
                                  {formatSavingsText(
                                    breakItem.savingsText,
                                    breakItem.discountType,
                                    breakItem.discountValue,
                                    calculation,
                                  )}
                                </span>
                              </div>
                            </InlineStack>
                          )}
                          {breakItem.freeShipping && (
                            <InlineStack gap="100" blockAlign="center">
                              <Icon source={CheckIcon} tone="success" />
                              <Text as="span" variant="bodySm" tone="success">
                                Free shipping
                              </Text>
                            </InlineStack>
                          )}
                        </BlockStack>
                      </InlineStack>

                      {/* Right Side: Pricing */}
                      <BlockStack gap="100" align="end"></BlockStack>
                    </InlineStack>
                  </Box>
                );
              })}
            </BlockStack>
          </BlockStack>
        </BlockStack>
      </Card>
    </div>
  );
}
