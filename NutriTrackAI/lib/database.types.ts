export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type FoodSearchRow = {
  id: string
  name: string
  calories_per_100g: number | null
  protein_per_100g: number | null
  carbs_per_100g: number | null
  fat_per_100g: number | null
  fiber_per_100g: number | null
  source: string
  serving_unit: string | null
  serving_weight_g: number | null
}

export type LogMealResultRow = {
  meal_id: string
  total_calories: number
  total_protein_g: number
  total_carbs_g: number
  total_fat_g: number
  total_fiber_g: number
}

export type DailyNutritionSummaryRow = {
  day_key: string
  meal_count: number
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
}

export type Database = {
  public: {
    Tables: {
      ai_generated_foods: {
        Row: {
          calories_per_100g: number
          carbs_per_100g: number
          confidence: number | null
          created_at: string | null
          fat_per_100g: number
          fiber_per_100g: number
          id: string
          name: string
          name_search: unknown
          protein_per_100g: number
          source: string
          times_used: number
          updated_at: string | null
        }
        Insert: {
          calories_per_100g: number
          carbs_per_100g?: number
          confidence?: number | null
          created_at?: string | null
          fat_per_100g?: number
          fiber_per_100g?: number
          id?: string
          name: string
          name_search?: unknown
          protein_per_100g?: number
          source: string
          times_used?: number
          updated_at?: string | null
        }
        Update: {
          calories_per_100g?: number
          carbs_per_100g?: number
          confidence?: number | null
          created_at?: string | null
          fat_per_100g?: number
          fiber_per_100g?: number
          id?: string
          name?: string
          name_search?: unknown
          protein_per_100g?: number
          source?: string
          times_used?: number
          updated_at?: string | null
        }
        Relationships: []
      }
      api_daily_usage: {
        Row: {
          call_count: number
          date: string
          provider: string
        }
        Insert: {
          call_count?: number
          date: string
          provider: string
        }
        Update: {
          call_count?: number
          date?: string
          provider?: string
        }
        Relationships: []
      }
      custom_foods: {
        Row: {
          calories_per_100g: number | null
          carbs_per_100g: number | null
          created_at: string | null
          fat_per_100g: number | null
          id: string
          ingredients: string[] | null
          name: string
          protein_per_100g: number | null
          serving_unit: string | null
          serving_weight_g: number | null
          user_id: string | null
        }
        Insert: {
          calories_per_100g?: number | null
          carbs_per_100g?: number | null
          created_at?: string | null
          fat_per_100g?: number | null
          id?: string
          ingredients?: string[] | null
          name: string
          protein_per_100g?: number | null
          serving_unit?: string | null
          serving_weight_g?: number | null
          user_id?: string | null
        }
        Update: {
          calories_per_100g?: number | null
          carbs_per_100g?: number | null
          created_at?: string | null
          fat_per_100g?: number | null
          id?: string
          ingredients?: string[] | null
          name?: string
          protein_per_100g?: number | null
          serving_unit?: string | null
          serving_weight_g?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'custom_foods_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      ifct_foods: {
        Row: {
          calories_per_100g: number | null
          carbs_per_100g: number | null
          fat_per_100g: number | null
          fiber_per_100g: number | null
          food_code: string | null
          id: string
          local_names: string[] | null
          name: string
          name_search: unknown
          protein_per_100g: number | null
          search_text: string | null
          serving_unit: string | null
          serving_weight_g: number | null
          source_ref: string
          verified: boolean
        }
        Insert: {
          calories_per_100g?: number | null
          carbs_per_100g?: number | null
          fat_per_100g?: number | null
          fiber_per_100g?: number | null
          food_code?: string | null
          id?: string
          local_names?: string[] | null
          name: string
          name_search?: unknown
          protein_per_100g?: number | null
          search_text?: string | null
          serving_unit?: string | null
          serving_weight_g?: number | null
          source_ref?: string
          verified?: boolean
        }
        Update: {
          calories_per_100g?: number | null
          carbs_per_100g?: number | null
          fat_per_100g?: number | null
          fiber_per_100g?: number | null
          food_code?: string | null
          id?: string
          local_names?: string[] | null
          name?: string
          name_search?: unknown
          protein_per_100g?: number | null
          search_text?: string | null
          serving_unit?: string | null
          serving_weight_g?: number | null
          source_ref?: string
          verified?: boolean
        }
        Relationships: []
      }
      label_nutrients: {
        Row: {
          carbs_g: number | null
          energy_kcal: number | null
          fat_g: number | null
          id: string
          meal_item_id: string | null
          protein_g: number | null
          raw_ocr_text: string | null
          serving_size: string | null
          sodium_mg: number | null
          sugar_g: number | null
        }
        Insert: {
          carbs_g?: number | null
          energy_kcal?: number | null
          fat_g?: number | null
          id?: string
          meal_item_id?: string | null
          protein_g?: number | null
          raw_ocr_text?: string | null
          serving_size?: string | null
          sodium_mg?: number | null
          sugar_g?: number | null
        }
        Update: {
          carbs_g?: number | null
          energy_kcal?: number | null
          fat_g?: number | null
          id?: string
          meal_item_id?: string | null
          protein_g?: number | null
          raw_ocr_text?: string | null
          serving_size?: string | null
          sodium_mg?: number | null
          sugar_g?: number | null
        }
        Relationships: [
          {
            foreignKeyName: 'label_nutrients_meal_item_id_fkey'
            columns: ['meal_item_id']
            isOneToOne: false
            referencedRelation: 'meal_items'
            referencedColumns: ['id']
          },
        ]
      }
      meal_items: {
        Row: {
          calories: number
          carbs_g: number | null
          fat_g: number | null
          fiber_g: number | null
          food_id: string | null
          food_name: string
          food_source: string | null
          id: string
          meal_id: string | null
          protein_g: number | null
          quantity: number
          size: string | null
          sodium_mg: number | null
          sugar_g: number | null
          weight_g: number | null
        }
        Insert: {
          calories: number
          carbs_g?: number | null
          fat_g?: number | null
          fiber_g?: number | null
          food_id?: string | null
          food_name: string
          food_source?: string | null
          id?: string
          meal_id?: string | null
          protein_g?: number | null
          quantity?: number
          size?: string | null
          sodium_mg?: number | null
          sugar_g?: number | null
          weight_g?: number | null
        }
        Update: {
          calories?: number
          carbs_g?: number | null
          fat_g?: number | null
          fiber_g?: number | null
          food_id?: string | null
          food_name?: string
          food_source?: string | null
          id?: string
          meal_id?: string | null
          protein_g?: number | null
          quantity?: number
          size?: string | null
          sodium_mg?: number | null
          sugar_g?: number | null
          weight_g?: number | null
        }
        Relationships: [
          {
            foreignKeyName: 'meal_items_meal_id_fkey'
            columns: ['meal_id']
            isOneToOne: false
            referencedRelation: 'meals'
            referencedColumns: ['id']
          },
        ]
      }
      meals: {
        Row: {
          created_at: string | null
          detection_source: string | null
          id: string
          logged_at: string
          meal_type: string | null
          total_calories: number | null
          total_carbs_g: number | null
          total_fat_g: number | null
          total_fiber_g: number | null
          total_protein_g: number | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          detection_source?: string | null
          id?: string
          logged_at: string
          meal_type?: string | null
          total_calories?: number | null
          total_carbs_g?: number | null
          total_fat_g?: number | null
          total_fiber_g?: number | null
          total_protein_g?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          detection_source?: string | null
          id?: string
          logged_at?: string
          meal_type?: string | null
          total_calories?: number | null
          total_carbs_g?: number | null
          total_fat_g?: number | null
          total_fiber_g?: number | null
          total_protein_g?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'meals_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: {
          activity_level: string | null
          age: number | null
          bmr: number | null
          onboarding_completed: boolean
          calorie_goal: number | null
          carbs_goal_g: number | null
          created_at: string | null
          fat_goal_g: number | null
          gender: string | null
          goal: string | null
          goal_weeks: number | null
          height_cm: number | null
          id: string
          name: string | null
          protein_goal_g: number | null
          target_weight_kg: number | null
          tdee: number | null
          weight_kg: number | null
        }
        Insert: {
          activity_level?: string | null
          age?: number | null
          bmr?: number | null
          onboarding_completed?: boolean
          calorie_goal?: number | null
          carbs_goal_g?: number | null
          created_at?: string | null
          fat_goal_g?: number | null
          gender?: string | null
          goal?: string | null
          goal_weeks?: number | null
          height_cm?: number | null
          id: string
          name?: string | null
          protein_goal_g?: number | null
          target_weight_kg?: number | null
          tdee?: number | null
          weight_kg?: number | null
        }
        Update: {
          activity_level?: string | null
          age?: number | null
          bmr?: number | null
          onboarding_completed?: boolean
          calorie_goal?: number | null
          carbs_goal_g?: number | null
          created_at?: string | null
          fat_goal_g?: number | null
          gender?: string | null
          goal?: string | null
          goal_weeks?: number | null
          height_cm?: number | null
          id?: string
          name?: string | null
          protein_goal_g?: number | null
          target_weight_kg?: number | null
          tdee?: number | null
          weight_kg?: number | null
        }
        Relationships: []
      }
      user_daily_usage: {
        Row: {
          call_count: number
          date: string
          user_id: string
        }
        Insert: {
          call_count?: number
          date: string
          user_id: string
        }
        Update: {
          call_count?: number
          date?: string
          user_id?: string
        }
        Relationships: []
      }
      user_favorites: {
        Row: {
          calories_per_100g: number
          carbs_per_100g: number
          created_at: string | null
          fat_per_100g: number
          fiber_per_100g: number
          food_id: string | null
          food_name: string
          food_source: string
          id: string
          protein_per_100g: number
          serving_unit: string | null
          serving_weight_g: number | null
          user_id: string
        }
        Insert: {
          calories_per_100g?: number
          carbs_per_100g?: number
          created_at?: string | null
          fat_per_100g?: number
          fiber_per_100g?: number
          food_id?: string | null
          food_name: string
          food_source?: string
          id?: string
          protein_per_100g?: number
          serving_unit?: string | null
          serving_weight_g?: number | null
          user_id: string
        }
        Update: {
          calories_per_100g?: number
          carbs_per_100g?: number
          created_at?: string | null
          fat_per_100g?: number
          fiber_per_100g?: number
          food_id?: string | null
          food_name?: string
          food_source?: string
          id?: string
          protein_per_100g?: number
          serving_unit?: string | null
          serving_weight_g?: number | null
          user_id?: string
        }
        Relationships: []
      }
      usda_foods: {
        Row: {
          calories_per_100g: number | null
          carbs_per_100g: number | null
          fat_per_100g: number | null
          id: string
          name: string
          name_search: unknown
          protein_per_100g: number | null
        }
        Insert: {
          calories_per_100g?: number | null
          carbs_per_100g?: number | null
          fat_per_100g?: number | null
          id?: string
          name: string
          name_search?: unknown
          protein_per_100g?: number | null
        }
        Update: {
          calories_per_100g?: number | null
          carbs_per_100g?: number | null
          fat_per_100g?: number | null
          id?: string
          name?: string
          name_search?: unknown
          protein_per_100g?: number | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_and_increment_user_api_usage: {
        Args: { p_daily_limit?: number; p_date: string; p_user_id: string }
        Returns: boolean
      }
      meal_activity_stats: {
        Args: { p_today: string; p_tz: string }
        Returns: { logged_days: string[]; total_meals: number; avg_calories: number }[]
      }
      get_daily_nutrition_summary: {
        Args: { p_end: string; p_start: string; p_tz?: string }
        Returns: DailyNutritionSummaryRow[]
      }
      increment_api_usage: {
        Args: { p_date: string; p_provider: string }
        Returns: undefined
      }
      increment_food_usage: {
        Args: { p_food_id: string }
        Returns: undefined
      }
      export_nutrition_data: { Args: Record<string, never>; Returns: Json }
      meal_history_page: {
        Args: {
          p_search: string
          p_type: string | null
          p_start: string | null
          p_end: string | null
          p_before: string | null
          p_before_id: string | null
        }
        Returns: { id: string; logged_at: string; meal_type: string; total_calories: number; meal_items: Json }[]
      }
      record_photo_choices: {
        Args: { p_mutation_id: string; p_items: Json }
        Returns: undefined
      }
      log_meal_once: {
        Args: Database["public"]["Functions"]["log_meal_with_items"]["Args"] & {
          p_user_id: string
          p_mutation_id: string
        }
        Returns: string
      }
      log_meal_with_items: {
        Args: {
          p_day_end: string
          p_day_start: string
          p_detection_source: string
          p_items: Json
          p_label?: Json | null
          p_logged_at: string
          p_meal_type: string
        }
        Returns: LogMealResultRow[]
      }
      resolve_food_nutrition: {
        Args: { p_name: string }
        Returns: FoodSearchRow[]
      }
      search_all_foods: {
        Args: { search_term: string }
        Returns: FoodSearchRow[]
      }
      search_user_foods: {
        Args: { p_limit?: number; p_term: string }
        Returns: FoodSearchRow[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

// ─── Convenience type helpers ─────────────────────────────────────────────────

type PublicSchema = Database['public']

/** Row type for any public table */
export type Tables<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Row']

/** Insert type for any public table */
export type TablesInsert<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Insert']

/** Update type for any public table */
export type TablesUpdate<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Update']
