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
// ── Template resolver ──
function resolveTemplate(str: string, qb: QuantityBreak): string {
  if (!str) return "";
  const discountUnit = qb.discountType === "PERCENTAGE" ? "%" : "$";
  return str
    .replace(/\{\{(quantity|min_value)\}\}/g, String(qb.quantity))
    .replace(/\{\{max_quantity\}\}/g, String(qb.maxQuantity || ""))
    .replace(/\{\{discount_value\}\}/g, String(qb.discountValue))
    .replace(/\{\{discount_unit\}\}/g, discountUnit);
}

interface QuantityBreak {
  quantity: number;
  maxQuantity: number;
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

export function WidgetPreview({
  title,
  breaks,
  basePrice = 29.99,
  currency = "USD",
  colors = {
    primary: "#2e2e30",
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
            <Text as="h2" variant="headingMd" fontWeight="semibold">
              Widget preview
            </Text>
            <div
              style={{
                backgroundColor: "#5b2ed8e0",
                color: "#fff",
                display: "inline-block",
                borderRadius: "8px",
                padding: "1px 18px",
                
              }}
            >
              <span>Live Preview...</span>
            </div>
          </InlineStack>

          {/* Widget Container */}
          <Box
        
          >
            <BlockStack gap="200">
              {/* Title */}
              <Box
                padding="300"
              >
                <Text as="p">{title || "-BUY IN BULK AND GET A DISCOUNT!-"}</Text>
              </Box>

              {/* Quantity Breaks List */}
              <BlockStack gap="300" >
                {sortedBreaks.map((breakItem, index) => {
                  const calculation = calculateDiscountedPrice(
                    basePrice,
                    breakItem.quantity,
                    breakItem.discountType,
                    breakItem.discountValue,
                  );
                  const resolvedDescription = resolveTemplate(
                    breakItem.description,
                    breakItem,
                  );
                  const isSelected = index === selectedIndex;
                  const hasSavings = calculation.savings > 0;

                  return (
                    <Box
                      key={index}
                      borderWidth="025"
                      borderColor={isSelected ? "border-brand" : "border"}
                      onClick={() => setSelectedIndex(index)}
                      style={{
                        cursor: "pointer",
                        transition: "all 0.2s ease",
                        // boxShadow: isSelected
                        //   ? `0 0 0 2px ${colors.primary}`
                        //   : "none",
                        boxShadow: "0 0 0 2px #8ebdd829",
                        padding: "13px",
                        borderRadius: "5px",
                        backgroundColor: "#acdffd29",
                        position:"relative"
                      }}
                    >
                      {calculation.savingsPercentage > 0 && (
                        <div
                          style={{
                            backgroundColor: "#5b2ed8e0",
                            color: "#fff",
                            display: "inline-block",
                            borderRadius: "5px",
                            padding: "1px 8px",
                            transform: "translatex(184px) rotate(5deg)",
                            position: "absolute",
                            top: "-13px"

                          }}
                        >
                          <span >
                            {breakItem.discountType === "PERCENTAGE"
                              ? `Save ${Math.round(calculation.savingsPercentage)}%`
                              : breakItem.discountType === "FIXED_AMOUNT" ||
                                  breakItem.discountType === "FIXED_PRICE"
                                ? `Save $${calculation.savings.toFixed(2)}`
                                : `Save ${Math.round(calculation.savingsPercentage)}%`}
                          </span>
                        </div>
                      )}

                      <InlineStack
                        align="space-between"
                        blockAlign="start"
                        wrap={false}
                      >
                        {/* Left Side: Radio + Description */}
                        <InlineStack gap="400" blockAlign="start" wrap={false}>
                          {/* Custom Radio Button */}
                          <div
                            style={{
                              width: "20px",
                              height: "20px",
                              minWidth: "20px",
                              border: `1px solid ${isSelected ? colors.primary : "#8C9196"}`,
                              borderRadius: "50%",
                              backgroundColor: isSelected
                                ? colors.primary
                                : "transparent",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              marginTop: "2px",
                            }}
                          >
                            {isSelected && (
                              <div
                                style={{
                                  width: "8px",
                                  height: "8px",
                                  backgroundColor: "white",
                                  borderRadius: "50%",
                                }}
                              />
                            )}
                          </div>

                          {/* Description */}

                          <BlockStack gap="100">
                            <Text
                              as="span"
                              variant="bodyLg"
                              fontWeight="semibold"
                            >
                              {/* {breakItem.description} */}
                              {resolvedDescription}
                            </Text>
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
                        <BlockStack gap="100" align="end">
                          <InlineStack
                            gap="200"
                            blockAlign="center"
                            align="end"
                          >
                            <Text
                              as="span"
                              variant="headingMd"
                              fontWeight="bold"
                            >
                              {formatPrice(
                                calculation.discountedPrice,
                                currency,
                              )}
                            </Text>
                          </InlineStack>
                          {hasSavings && (
                            <InlineStack
                              gap="200"
                              blockAlign="center"
                              align="end"
                            >
                              <Text as="span" variant="bodySm" tone="subdued">
                                <s>
                                  {formatPrice(
                                    calculation.originalPrice,
                                    currency,
                                  )}
                                </s>
                              </Text>
                            
                            </InlineStack>
                          )}
                        </BlockStack>
                      </InlineStack>
                    </Box>
                  );
                })}
              </BlockStack>

             
            </BlockStack>
          </Box>

        </BlockStack>
      </Card>
    </div>
  );
}
